import {
  cancelAutofill,
  createAutofillState,
  type FrontendAutofillPage,
} from './autofill'
import { appendUniqueItems } from './page'
import type { LoadedPageRecord } from './page'
import { RequestDelayCountdown } from './requestDelay'
import type { VibeRuntimeState } from './runtime'
import type { VibeAutofillOptions, VibeCursor } from '../types'

interface AutofillControllerContext {
  cancelRequest: () => void
  loadIfNearBottom: () => Promise<void> | undefined
  onLastCursor: (cursor: VibeCursor) => void
  onPages: (pages: readonly LoadedPageRecord[]) => void
  options?: VibeAutofillOptions
  state: VibeRuntimeState
}

export class VibeAutofillController {
  private cycle = 0
  private readonly delayCountdown: RequestDelayCountdown
  private loadMoreRequested = false

  constructor(private readonly context: AutofillControllerContext) {
    this.delayCountdown = new RequestDelayCountdown(
      (delay) => Object.assign(context.state.autofill, delay),
    )
    this.syncCountdown()
  }

  beginCycle(): string {
    const { options, state } = this.context
    if (!options) return ''

    this.clearCountdown()
    this.loadMoreRequested = false
    const cycleId = `vibe-autofill-${Date.now().toString(36)}-${++this.cycle}`
    state.autofill = {
      ...createAutofillState(options, undefined, false),
      cycleId,
      status: 'filling',
    }
    return cycleId
  }

  async cancel(): Promise<void> {
    const { cancelRequest, options, state } = this.context
    await cancelAutofill(options, state, cancelRequest)
  }

  clearCountdown(): void {
    this.delayCountdown.clear()
  }

  syncCountdown(): void {
    const { autofill } = this.context.state
    this.delayCountdown.sync(
      autofill.strategy === 'backend' && autofill.status === 'waiting'
        ? autofill.nextRequestAt
        : null,
    )
  }

  noteLoadMore(): void {
    const { autofill } = this.context.state
    if (autofill.strategy === 'frontend' && autofill.status === 'filling') this.loadMoreRequested = true
  }

  // Pages append while autofill runs, so the viewer can reach the bottom before
  // it ends. No later scroll event would repeat that ignored request.
  continueIfRequested(): void {
    const { loadIfNearBottom, state } = this.context
    const requested = this.loadMoreRequested
    this.loadMoreRequested = false
    if (requested && state.infiniteScroll
      && ['complete', 'exhausted'].includes(state.autofill.status)) void loadIfNearBottom()
  }

  commitPage({ items, missing, received, record, requests, total }: FrontendAutofillPage): void {
    const { onLastCursor, onPages, state } = this.context
    state.items = appendUniqueItems(state.items, items)
    onLastCursor(record.cursor)
    onPages([record])
    state.next = record.next
    if (total !== undefined) state.total = total
    Object.assign(state.autofill, { missing, received, requests })
    if (state.isLoading) {
      // The surface hides cards during an initial load. Show this page while
      // the remaining requests continue as a load-more operation.
      state.isLoading = false
      state.isLoadingMore = true
    }
  }
}
