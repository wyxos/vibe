import { createApp, nextTick, reactive, type App, type WatchHandle } from 'vue'
import VibeSurface from '../components/VibeSurface.vue'
import { VibeSelectionController } from './selection'
import { attachSelectionApi } from './selectionApi'
import { surfaceOptions } from './surfaceOptions'
import type { VibeSelectionApi } from '../selection'
import { appendPageToState } from './appendPage'
import { createAutofillState, isAutofillActive } from './autofill'
import { VibeAutofillController } from './autofillController'
import { VibeAutoScrollController } from './autoScroll'
import { applyBackendAutofillUpdate, restoreBackendAutofillSession } from './backendAutofill'
import { restoreBacklog } from './backlogRestore'
import { autofillInitialPage } from './initialAutofill'
import { VibeFillController } from './fillController'
import { reconcileBeforeFill } from './fillReconciliation'
import type { VibeSurfaceExpose } from './feed'
import { createFeedFooterActions } from './feedFooter'
import { createInitialRuntimeState } from './initialRuntimeState'
import { resolveVibeTarget, validateOptions, validateTotal } from './options'
import { pageCurrentCursor, validatePage } from './page'
import { performPageRequest } from './pageRequest'
import { PageReplacementController, type VibePageReplacementOptions } from './pageReplacement'
import { setLoadingLock } from './loadingLock'
import { RemovalReconciliationController } from './removalReconciliationController'
import { createRemovalControllers, type RemovalControllers } from './removalControllers'
import { ResponsiveLayoutController } from './responsiveLayoutController'
import { updateReelAutoAdvanceState } from './reelAutoAdvance'
import { VibeReelAudioController } from './reelAudioController'
import { setReelInfoSheetEnabled } from './reelInfoSheet'
import { VibeRouteSync } from './vibeRouting'
import { openMasonryReel } from './reelViewer'
import { createItemSnapshot, snapshotState, watchStateSnapshots, type VibeRuntimeState } from './runtime'
import { applyItemUpdates } from './updateItems'
import type {
  CreateVibeOptions, VibeAutofillSessionSnapshot, VibeBackendAutofillUpdate,
  VibeBackendFillUpdate, VibeCursor, VibeFillSessionSnapshot, VibeFillTarget, VibeInstance,
  VibeItem, VibeItemId, VibeItemPlacement, VibeLayoutMode, VibeMediaRemoval, VibeMediaTarget,
  VibePage, VibePageRequest, VibeRemoval, VibeReelAutoAdvanceOptions, VibeReelAudioState,
  VibeReelItemTarget, VibeReelNavigationResult, VibeState,
} from '../types'
import type { VibeItemRemovalOptions } from './itemRemovalOptions'
class VibeController implements Omit<VibeInstance, keyof VibeSelectionApi> {
  readonly selection: VibeSelectionController
  private app: App<Element> | null = null
  private readonly autoScroll: VibeAutoScrollController
  private readonly autofillController: VibeAutofillController
  private abortController: AbortController | null = null
  private pendingRequest: Promise<void> | null = null
  private requestVersion = 0
  private restoreController: AbortController | null = null
  private readonly responsiveLayout: ResponsiveLayoutController
  private readonly routing: VibeRouteSync
  private readonly fillController: VibeFillController
  private readonly exactMediaRemoval: RemovalControllers['exactMediaRemoval']
  private readonly itemRemoval: RemovalControllers['itemRemoval']
  private readonly removalReconciliation: RemovalReconciliationController
  private readonly reelForward: RemovalControllers['reelForward']
  private readonly reelRemoval: RemovalControllers['reelRemoval']
  private surface: VibeSurfaceExpose | null = null
  private stopStateWatcher: WatchHandle | null = null
  private lastLoadedCursor: VibeCursor = null
  private readonly notificationItems: ReturnType<typeof createItemSnapshot>
  private readonly reelAudio: VibeReelAudioController
  private readonly state: VibeRuntimeState
  private readonly pageReplacement: PageReplacementController
  constructor(private readonly options: CreateVibeOptions) {
    validateOptions(options)
    const layoutMode = options.layout ?? 'masonry'
    this.state = reactive(createInitialRuntimeState(options, layoutMode))
    this.selection = new VibeSelectionController({
      ...options, getItems: () => this.state.items,
      setItems: (items) => { this.state.items = items },
    })
    this.reelAudio = new VibeReelAudioController(options)
    this.lastLoadedCursor = options.initialPage ? pageCurrentCursor(options.initialPage) : null
    this.notificationItems = createItemSnapshot(this.state)
    this.autoScroll = new VibeAutoScrollController({
      getScrollElement: () => this.surface?.getAutoScrollElement() ?? null,
      state: this.state.autoScroll,
    })
    this.autofillController = new VibeAutofillController({
      cancelRequest: () => this.cancelRequest(!this.pageReplacement?.isActive()),
      loadIfNearBottom: () => this.surface?.loadIfNearBottom(),
      onLastCursor: (cursor) => this.setCurrentCursor(cursor),
      onPages: (pages) => this.removalReconciliation.recordPages(pages),
      options: options.autofill,
      state: this.state,
    })
    this.removalReconciliation = new RemovalReconciliationController(options)
    this.removalReconciliation.recordInitialPage(options.initialPage)
    this.fillController = new VibeFillController({
      filterItems: (items) => this.removalReconciliation.filterItems(items),
      fill: options.fill,
      loadPage: options.loadPage
        ? (request) => this.loadFilteredPage(request)
        : undefined,
      needsFrontendPreparation: () => this.removalReconciliation.needsReconciliation(this.state.items),
      onLastCursor: (cursor) => this.setCurrentCursor(cursor),
      onPages: (pages) => this.removalReconciliation.recordPages(pages),
      prepareFrontend: ({ isCurrent, onDelayChange, signal }) => reconcileBeforeFill({
        controller: this.removalReconciliation,
        isCurrent,
        loadPage: options.loadPage!,
        onDelayChange,
        setLastCursor: (cursor) => this.setCurrentCursor(cursor),
        signal,
        state: this.state,
      }),
      state: this.state,
    })
    this.routing = new VibeRouteSync(options.routing, this.state)
    const removals = createRemovalControllers({
      historyLimit: options.removalHistoryLimit,
      onActivate: (postId) => this.setActiveReelPost(postId),
      onCloseReel: () => this.closeMasonryReel(),
      onItemsRemoved: (postIds) => this.removalReconciliation.remove(postIds),
      onItemsRestored: (postIds) => this.removalReconciliation.restore(postIds),
      replenishAfterRemoval: (allowManualPaging) => this.replenishAfterRemoval(allowManualPaging),
      state: this.state,
      surface: () => this.surface,
    })
    this.exactMediaRemoval = removals.exactMediaRemoval
    this.itemRemoval = removals.itemRemoval
    this.reelForward = removals.reelForward
    this.reelRemoval = removals.reelRemoval
    this.pageReplacement = new PageReplacementController({
      state: this.state, surface: () => this.surface,
      prepare: async () => {
        this.selection.cancel()
        this.cancelRequest(false)
        if (isAutofillActive(this.state.autofill)) await this.cancelAutofill()
        if (this.fillController.isActive()) await this.cancelFill()
      },
      commit: (page) => {
        this.resetFeedVisit()
        this.setCurrentCursor(pageCurrentCursor(page))
        this.removalReconciliation.recordInitialPage(page)
        if (this.state.reelOrigin === null) this.routing.syncFeed()
      },
    })
    this.responsiveLayout = new ResponsiveLayoutController(layoutMode, this.state, () => {
      this.routing.syncFeed()
    })
    this.startStateNotifications()
  }
  async mount(): Promise<void> {
    if (this.app) throw new Error('Vibe is already mounted.')
    this.startStateNotifications()
    const target = resolveVibeTarget(this.options.target)
    this.responsiveLayout.mount(target)
    this.app = createApp(VibeSurface, {
      ...surfaceOptions(this.options),
      feedFooterActions: createFeedFooterActions(this),
      reelAudioState: this.reelAudio.state,
      selection: this.selection,
      state: this.state,
      onActiveReelChange: (postId: VibeItemId) => { if (this.state.reelForward.status === 'idle') this.setActiveReelPost(postId) },
      onCloseReel: () => this.closeMasonryReel(),
      onLoadMore: () => { this.autofillController.noteLoadMore(); void this.loadNext() },
      onOpenReel: (postId: VibeItemId) => openMasonryReel(this.state, this.routing, postId),
      onReelInfoSheetChange: (enabled: boolean) => this.setReelInfoSheet(enabled),
      onReelAudioChange: (state: VibeReelAudioState) => this.reelAudio.set(state, true),
      onRetryEnd: () => { void this.retryEnd() },
      onRetryForward: () => { void this.retryReelForward() },
    })
    this.surface = this.app.mount(target) as unknown as VibeSurfaceExpose
    this.autoScroll.mount()
    await restoreBacklog(this.options.restoreBacklog, (page) => this.appendPage(page), (controller) => { this.restoreController = controller })
    if (!this.options.initialPage && this.state.items.length === 0) await this.reload()
    else if (this.options.autofill && this.state.autofill.status === 'idle'
      && !this.fillController.isActive() && !this.state.loadMoreLocked) {
      await this.startInitialAutofill()
    }
  }
  destroy(): void {
    this.selection.destroy()
    this.restoreController?.abort()
    this.restoreController = null
    this.autoScroll.destroy()
    this.fillController.destroy()
    this.cancelRequest()
    this.reelForward.destroy()
    this.reelRemoval.reset()
    this.exactMediaRemoval.reset()
    this.itemRemoval.destroy()
    this.removalReconciliation.reset()
    this.responsiveLayout.destroy()
    this.stopStateWatcher?.()
    this.stopStateWatcher = null
    this.app?.unmount()
    this.app = null
    this.surface = null
  }
  getState(): VibeState { return snapshotState(this.state) }
  getReelAudioState(): VibeReelAudioState { return this.reelAudio.get() }
  setReelAudioState(state: VibeReelAudioState): void { this.reelAudio.set(state) }
  removeMedia(target: VibeMediaTarget): VibeMediaRemoval | null {
    return this.exactMediaRemoval.remove(target)
  }
  removeMediaAnimated(target: VibeMediaTarget): Promise<VibeMediaRemoval | null> {
    return this.reelRemoval.prepareMedia(target).then(() => this.exactMediaRemoval.remove(target))
  }
  removeItems(postIds: readonly VibeItemId[], options?: VibeItemRemovalOptions): Promise<VibeRemoval> { return this.itemRemoval.remove(postIds, options) }
  restoreItems(placements: readonly VibeItemPlacement[]): void { this.itemRemoval.restoreItems(placements) }
  restoreMediaRemoval(removal: VibeMediaRemoval): boolean { return this.exactMediaRemoval.restore(removal) }
  restoreRemoval(removal: VibeRemoval): boolean { return this.itemRemoval.restoreRemoval(removal) }
  updateItems(items: readonly VibeItem[]): VibeItemId[] { return applyItemUpdates(this.state, items) }
  retryReelForward(): Promise<void> { return this.reelForward.retry() }
  retryFill(): Promise<void> { return this.fillController.retry(this.removalReconciliation.hasPendingSession()) }
  undoLastRemoval(): VibeRemoval | null { return this.itemRemoval.undoLast() }
  nextReelMediaItem(): boolean { return this.surface?.changeActiveReelMedia(1) ?? false }
  previousReelMediaItem(): boolean { return this.surface?.changeActiveReelMedia(-1) ?? false }
  nextReelPost(): boolean { return this.surface?.moveActiveReelPost(1) ?? false }
  previousReelPost(): boolean { return this.surface?.moveActiveReelPost(-1) ?? false }
  navigateToReelItem(target: VibeReelItemTarget): VibeReelNavigationResult {
    return this.surface?.navigateToReelItem(target) ?? 'reel-inactive'
  }
  pauseAutoScroll(): void { this.autoScroll.setPaused(true) }
  resumeAutoScroll(): void { this.autoScroll.setPaused(false) }
  setAutoScroll(enabled: boolean, speedPxPerSecond?: number): void {
    this.autoScroll.setEnabled(enabled, speedPxPerSecond)
  }
  setAutoScrollSpeed(speedPxPerSecond: number): void {
    this.autoScroll.setSpeed(speedPxPerSecond)
  }
  applyAutofillUpdate(update: VibeBackendAutofillUpdate): boolean {
    const applied = applyBackendAutofillUpdate(this.options.autofill, this.state, update)
    if (applied) this.autofillController.syncCountdown()
    return applied
  }
  cancelAutofill(): Promise<void> { return this.autofillController.cancel() }
  async cancelLoading(): Promise<void> {
    this.state.loadMoreLocked = false
    this.cancelRequest()
    if (this.fillController.isActive()) {
      await this.cancelFill()
      return
    }
    if (isAutofillActive(this.state.autofill)) {
      await this.cancelAutofill()
      return
    }
  }
  applyFillUpdate(update: VibeBackendFillUpdate): boolean {
    return this.fillController.applyUpdate(update)
  }
  cancelFill(): Promise<void> {
    return this.fillController.cancel()
  }
  async fill(target: VibeFillTarget): Promise<void> {
    if (this.state.loadMoreLocked || this.pageReplacement.isActive()) return
    if (this.pendingRequest || isAutofillActive(this.state.autofill)) {
      throw new Error('Vibe cannot fill while another page operation is active.')
    }
    await this.fillController.start(target)
  }
  restoreAutofillSession(snapshot: VibeAutofillSessionSnapshot): boolean {
    const restored = restoreBackendAutofillSession(this.options.autofill, this.state, snapshot)
    if (restored) this.autofillController.syncCountdown()
    return restored
  }
  restoreFillSession(snapshot: VibeFillSessionSnapshot): boolean {
    return this.fillController.restoreSession(snapshot)
  }
  loadNext(): Promise<void> { return this.startLoadMore(() => this.loadNextSequence()) }
  appendPage(pageValue: VibePage): void { appendPageToState(pageValue, this.state, this.removalReconciliation, (cursor) => this.setCurrentCursor(cursor)) }
  replenishAfterRemoval(allowManualPaging = true): Promise<void> { return this.startLoadMore(() => this.replenishAfterRemovalSequence(allowManualPaging)) }
  private async startLoadMore(operation: () => Promise<void>): Promise<void> {
    if (this.pageReplacement.isActive()) return
    if (this.pendingRequest) return this.pendingRequest
    if (this.state.loadMoreLocked) return
    if (isAutofillActive(this.state.autofill) || this.fillController.isActive()) return
    if (!this.options.loadPage) return
    if (this.state.next === null
      && !this.removalReconciliation.needsReconciliation(this.state.items)) return
    this.state.isLoadingMore = true
    this.state.nextPageError = null
    const request = operation()
    this.pendingRequest = request
    return request.finally(() => {
      if (this.pendingRequest !== request) return
      this.pendingRequest = null
      this.state.isLoadingMore = false
      this.autofillController.continueIfRequested()
    })
  }
  async refresh(): Promise<void> { return this.replaceFeed(this.lastLoadedCursor, 'refresh') }
  async reload(): Promise<void> { return this.replaceFeed(null, 'reload') }
  replacePage(page: VibePage, options?: VibePageReplacementOptions): Promise<void> { return this.pageReplacement.replace(page, options) }
  private async replaceFeed(cursor: VibeCursor, action: 'refresh' | 'reload'): Promise<void> {
    if (!this.options.loadPage) throw new Error(`Vibe cannot ${action} without loadPage.`)
    if (isAutofillActive(this.state.autofill)) await this.cancelAutofill()
    if (this.fillController.isActive()) await this.cancelFill()
    this.cancelRequest()
    this.resetFeedVisit()
    this.surface?.resetMediaLifecycle()
    this.state.error = null
    this.state.current = null
    this.state.isLoading = true
    this.state.items = []
    this.state.next = null
    this.state.nextPageError = null
    this.state.total = null
    return this.startRequest(cursor, false)
  }
  private resetFeedVisit(): void {
    this.selection.cancel()
    this.state.autofill = createAutofillState(this.options.autofill, undefined, false)
    this.fillController.reset()
    this.reelForward.reset()
    this.reelRemoval.reset()
    this.exactMediaRemoval.reset()
    this.itemRemoval.reset()
    this.removalReconciliation.reset()
  }
  private async loadFilteredPage(request: VibePageRequest): Promise<VibePage> {
    const loadPage = this.options.loadPage
    if (!loadPage) throw new Error('Vibe cannot load a page without loadPage.')
    const page = validatePage(await loadPage(request))
    return { ...page, items: this.removalReconciliation.filterItems(page.items) }
  }
  private async loadNextSequence(): Promise<void> {
    if (this.removalReconciliation.needsReconciliation(this.state.items)) {
      const reconciled = await this.reconcileBeforeNext()
      if (!reconciled) return
    }
    if (this.state.loadMoreLocked || this.state.next === null) return
    await this.fetchPage(this.state.next, true)
  }
  private async replenishAfterRemovalSequence(allowManualPaging: boolean): Promise<void> {
    if (!allowManualPaging && !this.state.infiniteScroll) return
    const itemCount = this.state.items.length
    if (this.removalReconciliation.needsReconciliation(this.state.items)) {
      const reconciled = await this.reconcileBeforeNext(!allowManualPaging)
      if (!reconciled || this.state.items.length > itemCount) return
    }
    if (this.state.loadMoreLocked || (!allowManualPaging && !this.state.infiniteScroll) || this.state.next === null) return
    await this.fetchPage(this.state.next, true)
  }
  private async reconcileBeforeNext(pauseWhenManual = false): Promise<boolean> {
    const loadPage = this.options.loadPage
    if (!loadPage) return false
    const requestVersion = ++this.requestVersion
    const abortController = new AbortController()
    this.abortController = abortController
    try {
      const status = await reconcileBeforeFill({
        controller: this.removalReconciliation,
        isCurrent: () => requestVersion === this.requestVersion,
        loadPage,
        onDelayChange: () => undefined,
        pauseWhenManual,
        setLastCursor: (cursor) => this.setCurrentCursor(cursor),
        signal: abortController.signal,
        state: this.state,
      })
      if (requestVersion === this.requestVersion && status === 'complete') this.state.nextPageError = null
      return requestVersion === this.requestVersion && status === 'complete'
    } catch (error: unknown) {
      if (!abortController.signal.aborted && requestVersion === this.requestVersion) {
        this.state.nextPageError = error
      }
      return false
    } finally {
      if (this.abortController === abortController) this.abortController = null
    }
  }
  async retryEnd(): Promise<void> {
    if (this.pageReplacement.isActive()) return
    if (this.pendingRequest) return this.pendingRequest
    if (this.state.loadMoreLocked) return
    if (isAutofillActive(this.state.autofill) || this.fillController.isActive()) return
    if (this.state.next !== null || !this.options.loadPage) return
    this.state.isLoadingMore = true
    this.state.nextPageError = null
    return this.startRequest(this.lastLoadedCursor, true)
  }
  setInfiniteScroll(enabled: boolean): void {
    this.state.infiniteScroll = enabled
    if (enabled) {
      void nextTick(() => this.surface?.loadIfNearBottom())
    }
  }
  setLoadMoreLocked(locked: boolean): void {
    setLoadingLock(this.state, locked, {
      getPending: () => this.pendingRequest,
      hasPendingSession: () => this.removalReconciliation.hasPendingSession(),
      loadNext: () => this.loadNext(),
      resumeFill: () => this.fillController.resume(this.removalReconciliation.hasPendingSession()),
      loadIfNearBottom: () => this.surface?.loadIfNearBottom(),
    })
  }
  setTotal(total: number | null): void {
    validateTotal(total)
    this.state.total = total
  }
  setReelAutoAdvance(update: boolean | VibeReelAutoAdvanceOptions): void {
    updateReelAutoAdvanceState(this.state.reelAutoAdvance, update)
  }
  setReelPreviews(enabled: boolean): void {
    this.state.reelPreviews = enabled
  }
  setReelInfoSheet(enabled: boolean): void {
    setReelInfoSheetEnabled(this.state.reelInfoSheet, this.options.reelInfoSheet, enabled)
  }
  setLayout(layout: VibeLayoutMode): void {
    this.responsiveLayout.setLayout(layout)
  }
  openReel(postId: VibeItemId): void {
    if (this.state.layout === 'reel' || !this.state.items.some((item) => item.postId === postId)) return
    this.surface?.openReel(postId)
  }
  closeReel(): void { this.surface?.closeReel() }
  private closeMasonryReel(): void {
    if (this.state.reelOrigin !== 'masonry') return
    this.state.activeReelPostId = null
    this.state.reelOrigin = null
    this.routing.syncFeed()
  }
  private setActiveReelPost(postId: VibeItemId): void {
    if (this.state.layout !== 'reel' && this.state.reelOrigin !== 'masonry') return
    this.state.activeReelPostId = postId
    this.routing.syncReel(postId)
  }
  private cancelRequest(cancelReplacement = true): void {
    if (cancelReplacement) this.pageReplacement.cancel()
    this.autofillController.clearCountdown()
    this.requestVersion += 1
    this.abortController?.abort()
    this.abortController = null
    this.pendingRequest = null
    this.state.isLoading = false
    this.state.isLoadingMore = false
  }
  private async fetchPage(cursor: VibeCursor, append: boolean): Promise<void> {
    if (!this.options.loadPage) return
    const requestVersion = ++this.requestVersion
    const abortController = new AbortController()
    this.abortController = abortController
    await performPageRequest({
      append,
      autofillController: this.autofillController,
      cursor,
      isCurrent: () => requestVersion === this.requestVersion,
      loadPage: (request) => this.loadFilteredPage(request),
      onLastCursor: (loadedCursor) => this.setCurrentCursor(loadedCursor),
      onPages: (pages) => this.removalReconciliation.recordPages(pages),
      options: this.options,
      signal: abortController.signal,
      state: this.state,
    })
    if (requestVersion === this.requestVersion) this.abortController = null
  }
  private startRequest(cursor: VibeCursor, append: boolean): Promise<void> {
    const request = this.fetchPage(cursor, append)
    this.pendingRequest = request
    return request.finally(() => {
      if (this.pendingRequest !== request) return
      this.pendingRequest = null
      this.autofillController.continueIfRequested()
    })
  }
  private startInitialAutofill(): Promise<void> {
    const requestVersion = ++this.requestVersion
    const abortController = new AbortController()
    const cycleId = this.autofillController.beginCycle()
    this.abortController = abortController
    this.state.isLoadingMore = true
    const request = autofillInitialPage({
      cycleId,
      isCurrent: () => requestVersion === this.requestVersion,
      loadPage: (request) => this.loadFilteredPage(request),
      onPage: (page) => this.autofillController.commitPage(page),
      options: this.options,
      signal: abortController.signal,
      state: this.state,
    }).catch((error: unknown) => {
      if (abortController.signal.aborted || requestVersion !== this.requestVersion) return
      this.state.autofill.error = error
      this.state.autofill.status = 'error'
      this.state.nextPageError = error
    }).finally(() => {
      if (requestVersion !== this.requestVersion) return
      this.autofillController.syncCountdown()
      this.abortController = null
      this.state.isLoadingMore = false
      if (this.pendingRequest === request) this.pendingRequest = null
      this.autofillController.continueIfRequested()
    })
    this.pendingRequest = request
    return request
  }
  private startStateNotifications(): void {
    const onStateChange = this.options.onStateChange
    if (!onStateChange || this.stopStateWatcher) return
    this.stopStateWatcher = watchStateSnapshots(this.state, this.notificationItems, onStateChange)
  }
  private setCurrentCursor(cursor: VibeCursor): void { this.lastLoadedCursor = this.state.current = cursor }
}
export const createVibe = (options: CreateVibeOptions): VibeInstance => attachSelectionApi(new VibeController(options))
