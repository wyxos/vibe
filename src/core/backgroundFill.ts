import type { VibeCursor, VibeItemId, VibeRequestDelayOptions } from '../types'
import { getRequestDelayMs, validateRequestDelayOptions } from './requestDelay'
import { validateFillTarget } from './fill'

export interface VibeBackgroundFillState {
  readonly status: 'idle' | 'filling' | 'waiting' | 'paused' | 'cancelling' | 'cancelled' | 'complete' | 'exhausted' | 'error'
  readonly next: VibeCursor
  readonly completedRequests: number
  readonly received: number
  readonly targetItems: number
  readonly error: unknown
}

type Listener<T> = (state: VibeBackgroundFillState, page?: T) => void

export interface VibeBackgroundFillOptions<T> extends VibeRequestDelayOptions {
  targetItems: number
  /** Cursor to request. Null can identify the first request, but ends a returned page. */
  next: VibeCursor
  existingIds?: readonly VibeItemId[]
  received?: number
  completedRequests?: number
  nextRequestAt?: number | null
  maxEmptyPages?: number
  /** Transfer ownership of a request already sent, including its cancellation handle. */
  pending?: { page: Promise<T>; controller: AbortController }
  loadPage(request: { cursor: VibeCursor; signal: AbortSignal; received: number }): Promise<T>
  describePage(page: T): { ids: readonly VibeItemId[]; next: VibeCursor }
  onProgress?: Listener<T>
}

// A provider deadline has no completion event. Use one abortable wake-up
// instead of ticking a countdown when no renderer is mounted.
function waitUntil(deadline: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, Math.max(0, deadline - Date.now()))
    signal.addEventListener('abort', abort, { once: true })
  })
}

/** A bounded item fill independent of any mounted feed. Pause takes effect
 * between pages. Cancelling waits for the current loader to settle. */
export function createVibeBackgroundFill<T>(options: VibeBackgroundFillOptions<T>) {
  validateFillTarget({ items: options.targetItems })
  validateRequestDelayOptions(options, 'background fill')
  const { targetItems, received = 0, completedRequests = 0 } = options
  if (![received, completedRequests].every(value => Number.isSafeInteger(value) && value >= 0))
    throw new RangeError('Expected non-negative integer progress.')
  if (options.maxEmptyPages !== undefined && (!Number.isSafeInteger(options.maxEmptyPages) || options.maxEmptyPages < 1))
    throw new RangeError('Expected a positive empty page limit.')

  const ids = new Set(options.existingIds)
  const visited = new Set<VibeCursor>()
  const controller = options.pending?.controller ?? new AbortController()
  const { signal } = controller
  let page = options.pending?.page
  // A transferred request may reject before start() is called.
  void page?.catch(() => {})
  let deadline = options.nextRequestAt ?? 0
  let state: VibeBackgroundFillState = {
    status: 'idle', received, completedRequests, targetItems, next: options.next, error: null,
  }
  let view: { show: Listener<T>; ready: Promise<void>; unlock(): void; release(): void } | undefined
  let paused = false
  let wake: AbortController | undefined
  let running: Promise<void> = Promise.resolve()

  function publish(change: Partial<VibeBackgroundFillState>, result?: T) {
    state = { ...state, ...change }
    options.onProgress?.(state, result)
    view?.show(state, result)
  }

  async function run() {
    let empty = 0
    try {
      publish({ status: 'filling', error: null })
      while (!signal.aborted) {
        const cursor = state.next
        if (!page) {
          if (paused) return publish({ status: 'paused' })
          if (state.received >= targetItems) return publish({ status: 'complete' })
          if (visited.has(cursor)) throw new Error('The feed repeated a cursor.')
          if (deadline > Date.now()) {
            wake = new AbortController()
            publish({ status: 'waiting' })
            await waitUntil(deadline, wake.signal)
            wake = undefined
          }
          while (view) {
            const current = view
            await current.ready
            if (view === current) break
          }
          if (signal.aborted || paused || state.received >= targetItems) continue
          publish({ status: 'filling' })
          if (signal.aborted || paused) continue
          page = options.loadPage({ cursor, signal, received: state.received })
        }
        let result: T
        try { result = await page } finally { page = undefined }
        if (signal.aborted) return
        const { ids: incoming, next } = options.describePage(result)
        visited.add(cursor)
        const before = ids.size
        for (const id of incoming) ids.add(id)
        const added = ids.size - before
        const count = state.completedRequests + 1
        deadline = Date.now() + getRequestDelayMs(count, options)
        publish({ received: state.received + added, next, completedRequests: count }, result)
        if (signal.aborted) return
        if (state.received >= targetItems) return publish({ status: 'complete' })
        if (next === null) return publish({ status: 'exhausted' })
        empty = added ? 0 : empty + 1
        if (options.maxEmptyPages && empty >= options.maxEmptyPages)
          throw new Error('No new items in ' + empty + ' pages. Retry to keep looking.')
      }
    } catch (error) {
      if (!signal.aborted) publish(paused && wake?.signal.aborted
        ? { status: 'paused' } : { status: 'error', error })
    } finally { wake = undefined }
  }

  function launch(from: VibeBackgroundFillState['status']) {
    if (state.status === from) {
      paused = false
      running = run()
    }
    return running
  }

  return {
    getState: () => state,
    start: () => launch('idle'),
    pause() { paused = true; wake?.abort() },
    resume: () => launch('paused'),
    retry: () => launch('error'),
    async cancel() {
      if (['cancelled', 'complete', 'exhausted'].includes(state.status)) return
      controller.abort()
      wake?.abort()
      view?.unlock()
      publish({ status: 'cancelling' })
      await running
      await page?.catch(() => {})
      if (state.status !== 'cancelled') publish({ status: 'cancelled' })
    },
    /** Restore persisted items after settled, then signal ready to accept new pages. */
    attach(show: Listener<T>) {
      view?.release()
      let ready!: () => void
      const current = {
        show, ready: new Promise<void>(resolve => { ready = resolve }),
        unlock: ready,
        release() { if (view === current) view = undefined; ready() },
      }
      view = current
      show(state)
      return { settled: page?.catch(() => {}) ?? Promise.resolve(), ready, release: current.release }
    },
    reconcile(currentIds: readonly VibeItemId[]) {
      ids.clear()
      for (const id of currentIds) ids.add(id)
      if (state.received !== ids.size) publish({ received: ids.size })
    },
  }
}
