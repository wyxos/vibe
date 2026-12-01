import { watch, type WatchHandle } from 'vue'

import type { VibeRuntimeState } from './runtime'
import type { VibeItem, VibeItemId } from '../types'

interface ReelForwardControllerOptions {
  onActivate: (postId: VibeItemId) => void
  onCloseReel: () => void
  replenishAfterRemoval: (allowManualPaging: boolean) => Promise<void>
  state: VibeRuntimeState
}

interface ForwardTarget {
  item: VibeItem
  postIndex: number
  token: object
  version: number
}

export class ReelForwardController {
  private forward: ForwardTarget | null = null
  private forwardPromise: Promise<void> | null = null
  private forwardVersion = 0
  private readonly state: VibeRuntimeState
  private readonly stopSuccessorWatcher: WatchHandle

  constructor(private readonly options: ReelForwardControllerOptions) {
    this.state = options.state
    // A successor can arrive before the request that is filling the feed
    // finishes, for example when the host appends a saved page first.
    this.stopSuccessorWatcher = watch(
      () => this.state.reelForward.status === 'idle' || this.state.reelForwardIndex === null
        ? undefined
        : this.state.items[this.state.reelForwardIndex]?.postId,
      (postId) => {
        if (postId !== undefined) this.activateLoadedSuccessor()
      },
    )
  }

  start(token: object, postIndex: number, item: VibeItem): void {
    this.forward = {
      item,
      postIndex,
      token,
      version: ++this.forwardVersion,
    }
    this.state.reelForward = { error: null, status: 'loading' }
    this.state.reelForwardIndex = postIndex
    this.state.reelForwardItem = item
    void this.startForwardRequest()
  }

  cancel(token: object): VibeItem | null {
    if (this.forward?.token !== token || this.state.reelForward.status === 'idle') {
      return null
    }

    const item = this.forward.item
    this.forwardVersion += 1
    this.forward = null
    this.clearState()
    return item
  }

  destroy(): void {
    this.reset()
    this.stopSuccessorWatcher()
  }

  reset(): void {
    this.forwardVersion += 1
    this.forward = null
    this.forwardPromise = null
    this.clearState()
  }

  retry(): Promise<void> {
    if (!this.forward || this.state.reelForward.status === 'idle') return Promise.resolve()
    if (this.forwardPromise) return this.forwardPromise.then(() => this.retry())
    this.state.nextPageError = null
    this.state.reelForward = { error: null, status: 'loading' }
    return this.startForwardRequest(true)
  }

  private activateLoadedSuccessor(): boolean {
    const target = this.forward
    if (!target || this.state.reelForward.status === 'idle') return false
    const successor = this.state.items[target.postIndex]
    if (!successor) return false
    this.forward = null
    this.clearState()
    this.options.onActivate(successor.postId)
    return true
  }

  private clearState(): void {
    this.state.reelForward = { error: null, status: 'idle' }
    this.state.reelForwardIndex = null
    this.state.reelForwardItem = null
  }

  private stopAtPaginationBoundary(allowManualPaging: boolean): boolean {
    if (!this.state.loadMoreLocked && (this.state.infiniteScroll || allowManualPaging)) return false
    if (this.state.reelOrigin === 'masonry') {
      this.reset()
      this.options.onCloseReel()
    } else {
      this.state.reelForward = { error: null, status: 'end' }
    }
    return true
  }

  private startForwardRequest(allowManualPaging = false): Promise<void> {
    if (this.forwardPromise) return this.forwardPromise
    const request = this.loadForward(allowManualPaging)
    this.forwardPromise = request
    return request.finally(() => {
      if (this.forwardPromise !== request) return
      this.forwardPromise = null
      if (this.forward && this.state.reelForward.status === 'loading') {
        void this.startForwardRequest(allowManualPaging)
      }
    })
  }

  private async loadForward(allowManualPaging: boolean): Promise<void> {
    const target = this.forward
    if (!target) return

    while (this.forward === target && target.version === this.forwardVersion) {
      if (this.activateLoadedSuccessor()) return
      if (this.stopAtPaginationBoundary(allowManualPaging)) return
      if (this.state.nextPageError) {
        this.state.reelForward = { error: this.state.nextPageError, status: 'error' }
        return
      }
      const previousCursor = this.state.next
      const previousLength = this.state.items.length
      await this.options.replenishAfterRemoval(allowManualPaging)
      if (this.forward !== target || target.version !== this.forwardVersion) return
      if (this.state.items[target.postIndex]) continue
      if (this.stopAtPaginationBoundary(allowManualPaging)) return
      if (this.state.nextPageError) {
        this.state.reelForward = { error: this.state.nextPageError, status: 'error' }
        return
      }
      if (this.state.next === null) {
        this.state.reelForward = { error: null, status: 'end' }
        return
      }
      if (
        this.state.next === previousCursor
        && this.state.items.length === previousLength
      ) {
        this.state.reelForward = {
          error: new Error('Vibe could not advance while page loading is unavailable.'),
          status: 'error',
        }
        return
      }
    }
  }
}
