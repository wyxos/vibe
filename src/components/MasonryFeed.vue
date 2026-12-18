<script setup lang="ts">
import type { MediaFailure } from '../core/mediaFailure'
import { computed, onBeforeUnmount, shallowRef, useId, watch, type CSSProperties } from 'vue'
import { isNearFeedBottom, type MasonryFeedProps } from '../core/feed'
import {
  calculateFullyVisibleMasonryIndices,
  calculateMasonryEntryOffset,
  projectMasonryLayout,
  type MasonryLayout,
} from '../core/masonry'
import { indexSnapshotsMatch, mergeOrderedIndices, projectMasonryViewportIndex, queryMasonryViewportIndex } from '../core/masonryViewportIndex'
import { resolveMasonryAutoScrollMedia, resolveMasonryMinColumnWidth, resolveMasonryOverscan, resolveMasonryScrollMedia } from '../core/masonryOptions'
import type { VibeItemId } from '../types'
import GalleryScrollbar from './GalleryScrollbar.vue'
import FeedFooter from './FeedFooter.vue'
import MediaCard from './MediaCard.vue'
import { useFeedLayoutResize } from './useFeedLayoutResize'
import { usePreparedMasonryReplacement } from './usePreparedMasonryReplacement'
import { useMasonryMediaVisibility } from './useMasonryMediaVisibility'
import { useSettledMasonryFeedLayout } from './useSettledMasonryFeedLayout'
import { useMasonrySelection } from './useMasonrySelection'
import { useMasonryScrollMedia } from './useMasonryScrollMedia'
import { useMasonryMountBatches } from './useMasonryMountBatches'
import { createCardPositions } from './cardPosition'
import { provideCardRegionReveal } from './useCardRegionReveal'
const MIN_GAP = 6
const MAX_GAP = 12
const REMOVAL_REFLOW_SUPPRESSION_MS = 250
let suppressAutomaticLoadUntil = 0
const props = withDefaults(defineProps<MasonryFeedProps>(), {
  leavingPostIds: () => new Set(),
  removalDelays: () => new Map(),
})
const emit = defineEmits<{
  activate: [postId: VibeItemId, input: 'keyboard' | 'pointer']
  error: [postId: VibeItemId, mediaIndex: number]
  mediaError: [postId: VibeItemId, failure: MediaFailure]
  fullyVisible: [postId: VibeItemId, mediaIndex: number]
  loadMore: []
  mediaChange: [postId: VibeItemId, mediaIndex: number]
  ready: [postId: VibeItemId, mediaIndex: number]
  retryEnd: []
  scrollChange: [scrolling: boolean]
  visible: [postId: VibeItemId, mediaIndex: number]
}>()
const galleryElement = shallowRef<HTMLElement | null>(null)
const galleryId = `vibe-masonry-${useId()}`
provideCardRegionReveal()
const masonryElement = shallowRef<HTMLElement | null>(null)
const { scrolling, onScrollbarDragChange, onScrollIntent, recordScroll } = useMasonryScrollMedia(galleryElement, measureViewport)
watch(scrolling, (active) => emit('scrollChange', active), { flush: 'sync' })
const scrollMedia = computed(() => resolveMasonryScrollMedia(props.masonry))
const pausingVideos = computed(() => scrolling.value && scrollMedia.value.pauseVideos)
const deferringMedia = computed(() => scrolling.value && scrollMedia.value.deferMediaLoading)
const masonryWidth = shallowRef(0)
const masonryGap = shallowRef(MIN_GAP)
const galleryViewportHeight = shallowRef(0)
const galleryContentHeight = shallowRef(0)
const masonryContentTop = shallowRef(0)
const fullyVisibleIndexSnapshot = shallowRef<readonly number[]>([])
const viewportIndexSnapshot = shallowRef<readonly number[]>([])
const overscanIndexSnapshot = shallowRef<readonly number[]>([])
let galleryScrollTop = 0
let masonryResizeObserver: ResizeObserver | null = null
let galleryResizeObserver: ResizeObserver | null = null
let resizeFrame: number | null = null
let viewportFrame: number | null = null
const feedLayout = computed(() => props.state?.layout === 'list' ? 'list' : 'masonry')
const masonryLayoutOptions = computed(() => {
  const additionalHeight = (props.cardHeader?.height ?? 0) + (props.cardFooter?.height ?? 0)
  return {
    additionalHeight,
    gap: masonryGap.value,
    listRowHeight: feedLayout.value === 'list' ? Math.max(96, additionalHeight) : undefined,
    minColumnWidth: resolveMasonryMinColumnWidth(props.masonry),
  }
})
let lastLayoutItems: MasonryLayout['items'] = []

function packUntilBottom(): number {
  const viewportBottom = galleryScrollTop
    - masonryContentTop.value
    + galleryViewportHeight.value
    + resolveMasonryOverscan(props.masonry, galleryViewportHeight.value)
  const mountedBottom = overscanIndexSnapshot.value.reduce((bottom, index) => {
    const position = lastLayoutItems[index]
    return position ? Math.max(bottom, position.y + position.height) : bottom
  }, 0)
  return Math.max(viewportBottom, mountedBottom)
}

function packThroughIndex(): number {
  return overscanIndexSnapshot.value.reduce(
    (highest, index) => Math.max(highest, index),
    -1,
  )
}

const settledMasonry = useSettledMasonryFeedLayout({
  geometry: masonryLayoutOptions,
  items: () => props.items,
  packThroughIndex,
  packUntilBottom,
  width: masonryWidth,
})
const settledMasonryLayout = settledMasonry.layout
const settledViewportIndex = settledMasonry.viewportIndex
const projectedMasonry = computed(() => (
  props.leavingPostIds.size === 0
    ? null
    : projectMasonryLayout(
      props.items,
      masonryWidth.value,
      masonryLayoutOptions.value,
      settledMasonryLayout.value,
      (index) => props.leavingPostIds.has(props.items[index]!.postId),
      {
        throughIndex: packThroughIndex(),
        untilBottom: packUntilBottom(),
      },
    )
))

const masonryLayout = computed<MasonryLayout>(() => {
  const projected = projectedMasonry.value
  if (!projected) return settledMasonryLayout.value
  return {
    columns: projected.columns,
    height: projected.height,
    items: projected.items,
  }
})

const projectedViewportIndex = computed(() => {
  const projected = projectedMasonry.value
  if (!projected) return null
  return projectMasonryViewportIndex(
    projected.items,
    projected.retainedIndices,
    settledViewportIndex.value,
    projected.fromIndex,
  )
})

const effectiveMasonryHeight = computed(() => {
  settledMasonryLayout.value
  return Math.max(
    galleryContentHeight.value,
    settledMasonry.reservedHeight(),
    props.leavingPostIds.size === 0
      ? masonryLayout.value.height
      : settledMasonryLayout.value.height,
  )
})

const layoutMotionIndices = useFeedLayoutResize(feedLayout, masonryElement, galleryElement, {
  position: index => masonryLayout.value.items[index],
  contentHeight: () => effectiveMasonryHeight.value,
  updateScrollTop: top => { galleryScrollTop = top; updateIndexSnapshots() },
})
const masonryStyle = computed<CSSProperties>(() => ({
  height: `${effectiveMasonryHeight.value}px`,
  '--vibe-list-thumbnail': `${masonryLayoutOptions.value.listRowHeight ?? 0}px`,
}))

const showLoadMore = computed(() => (
  !props.infiniteScroll
  || (
    galleryViewportHeight.value > 0
    && masonryContentTop.value + masonryLayout.value.height
      <= galleryViewportHeight.value + 1
  )
))

const viewportIndices = computed(() => new Set(viewportIndexSnapshot.value))
const autoScrolling = computed(() => props.state?.autoScroll.enabled === true && !props.state.autoScroll.paused)
// Auto-scroll keeps cards moving through the edges, so partly visible videos would start and stop constantly.
const playableIndices = computed(() => autoScrolling.value && resolveMasonryAutoScrollMedia(props.masonry).fullyVisibleVideosOnly
  ? new Set(fullyVisibleIndexSnapshot.value) : viewportIndices.value)
const mountBatches = useMasonryMountBatches(overscanIndexSnapshot, () => viewportIndices.value)
const mountedIndexSnapshot = mountBatches.mountedIndices
const { events, boxStyle, preview } = useMasonrySelection(props, viewportIndexSnapshot, masonryElement, masonryLayout)

const replacement = usePreparedMasonryReplacement(props, {
  width: () => masonryWidth.value, viewportHeight: () => galleryViewportHeight.value,
  scrollTop: () => galleryScrollTop, contentTop: () => masonryContentTop.value,
  overscan: () => resolveMasonryOverscan(props.masonry, galleryViewportHeight.value),
  layoutOptions: () => masonryLayoutOptions.value,
}, {
  ready: (id, index) => emit('ready', id, index), error: (id, index) => emit('error', id, index),
  failure: (id, failure) => emit('mediaError', id, failure),
})
const visibleItems = computed(() => {
  const indices = layoutMotionIndices.value.length
    ? mergeOrderedIndices(mountedIndexSnapshot.value, layoutMotionIndices.value)
    : mountedIndexSnapshot.value
  const active = indices.flatMap((index) => {
    const item = props.items[index]
    const position = masonryLayout.value.items[index]
    if (!item || !position || position.width <= 0 || position.height <= 0) return []

    return [{
      fetchPriority: viewportIndices.value.has(index) ? 'high' as const : 'low' as const,
      index, item, preparing: false, preparedStyle: undefined as CSSProperties | undefined,
    }]
  })
  const activeIds = new Set(active.map(row => row.item.postId))
  return [...active, ...replacement.rows.value.filter(row => !activeIds.has(row.item.postId))]
})

function calculateIndexSnapshot(overscan: number): number[] {
  const viewport = {
    scrollTop: galleryScrollTop - masonryContentTop.value,
    viewportHeight: galleryViewportHeight.value,
  }
  const projected = projectedViewportIndex.value
  const target = queryMasonryViewportIndex(
    projected ?? settledViewportIndex.value,
    { ...viewport, overscan },
  ).indices
  const settled = props.leavingPostIds.size === 0
    ? []
    : queryMasonryViewportIndex(
        settledViewportIndex.value,
        { ...viewport, overscan },
      ).indices.filter((index) => {
        const item = props.items[index]
        return item !== undefined && props.leavingPostIds.has(item.postId)
      })

  return mergeOrderedIndices(target, settled)
}
function updateIndexSnapshots(): void {
  const viewport = calculateIndexSnapshot(0)
  const overscan = calculateIndexSnapshot(resolveMasonryOverscan(
    props.masonry,
    galleryViewportHeight.value,
  ))

  if (!indexSnapshotsMatch(viewportIndexSnapshot.value, viewport)) {
    viewportIndexSnapshot.value = viewport
  }
  const fullyVisible = calculateFullyVisibleMasonryIndices(
    masonryLayout.value.items,
    viewport.filter((index) => {
      const item = props.items[index]
      return item && !props.leavingPostIds.has(item.postId)
    }),
    {
      scrollTop: galleryScrollTop - masonryContentTop.value,
      viewportHeight: galleryViewportHeight.value,
    },
  )
  if (!indexSnapshotsMatch(fullyVisibleIndexSnapshot.value, fullyVisible)) {
    fullyVisibleIndexSnapshot.value = fullyVisible
  }
  if (!indexSnapshotsMatch(overscanIndexSnapshot.value, overscan)) {
    overscanIndexSnapshot.value = overscan
  }
  mountBatches.sync()
}
function scheduleIndexSnapshotUpdate(): void {
  if (viewportFrame !== null) return

  viewportFrame = -1
  const requestedFrame = requestAnimationFrame(() => {
    viewportFrame = null
    updateIndexSnapshots()
  })
  if (viewportFrame !== null) viewportFrame = requestedFrame
}

useMasonryMediaVisibility({
  fullyVisibleIndices: () => fullyVisibleIndexSnapshot.value,
  items: () => props.items,
  mediaIndices: () => props.mediaIndices,
  onFullyVisible: (postId, mediaIndex) => emit('fullyVisible', postId, mediaIndex),
  onVisible: (postId, mediaIndex) => emit('visible', postId, mediaIndex),
  previewStates: () => props.previewStates,
  scrolling: () => deferringMedia.value,
  visibleIndices: () => viewportIndexSnapshot.value,
})
const cardPosition = createCardPositions()
function itemStyle(index: number): CSSProperties {
  const position = masonryLayout.value.items[index]
  const postId = props.items[index]?.postId
  if (!position || position.width <= 0 || position.height <= 0) return {}

  const entering = postId !== undefined && props.enteringPostIds.has(postId)
  const leaving = postId !== undefined && props.leavingPostIds.has(postId)
  const entryOffset = entering || leaving
    ? calculateMasonryEntryOffset({
        containerHeight: Math.max(galleryContentHeight.value, settledMasonryLayout.value.height),
        gap: masonryGap.value,
      })
    : 0
  const motionDelay = postId === undefined
    ? 0
    : leaving
      ? props.removalDelays.get(postId) ?? 0
      : entering
        ? props.entryDelays.get(postId) ?? 0
        : 0

  return {
    '--masonry-entry-delay': `${motionDelay}ms`,
    width: `${position.width}px`,
    height: `${position.height}px`,
    transform: `translate3d(${position.x}px, ${position.y + entryOffset}px, 0)`,
  }
}

function measureViewport(): void {
  const gallery = galleryElement.value
  if (!gallery) return

  galleryScrollTop = gallery.scrollTop
  galleryViewportHeight.value = gallery.clientHeight
  const styles = gallery.ownerDocument.defaultView?.getComputedStyle(gallery)
  const verticalPadding = (Number.parseFloat(styles?.paddingTop ?? '') || 0)
    + (Number.parseFloat(styles?.paddingBottom ?? '') || 0)
  galleryContentHeight.value = Math.max(0, gallery.clientHeight - verticalPadding)

  const masonry = masonryElement.value
  if (!masonry) return

  masonryContentTop.value = masonry.getBoundingClientRect().top
    - gallery.getBoundingClientRect().top
    + gallery.scrollTop
  updateIndexSnapshots()
}

function measureMasonry(element: HTMLElement): void {
  const viewportWidth = element.ownerDocument.documentElement.clientWidth
  masonryWidth.value = element.clientWidth
  masonryGap.value = Math.min(MAX_GAP, Math.max(MIN_GAP, viewportWidth * 0.0075))
  measureViewport()
}

function onScroll(event: Event): void {
  const element = event.currentTarget as HTMLElement | null
  if (!element) return
  recordScroll()
  galleryScrollTop = element.scrollTop
  settledMasonry.ensurePackedThrough(packUntilBottom())
  scheduleIndexSnapshotUpdate()
  loadIfNearBottom()
}
function loadIfNearBottom(): void {
  // Request the next page during a gesture; only media and host callbacks wait for the scroll to settle.
  if (!props.infiniteScroll || props.loadMoreLocked || Date.now() < suppressAutomaticLoadUntil) return
  const element = galleryElement.value
  if (element && isNearFeedBottom(element, props.masonry?.loadMoreThresholdPx)) emit('loadMore')
}
watch(() => props.items.length, (count, previous) => {
  if (count > 0 && count < previous) {
    suppressAutomaticLoadUntil = Date.now() + REMOVAL_REFLOW_SUPPRESSION_MS
  }
})
function getScrollElement(): HTMLElement | null {
  return galleryElement.value
}

watch(masonryElement, (element) => {
  masonryResizeObserver?.disconnect()
  masonryResizeObserver = null
  if (resizeFrame !== null) cancelAnimationFrame(resizeFrame)
  if (!element) return

  measureMasonry(element)
  if (typeof ResizeObserver === 'undefined') return

  masonryResizeObserver = new ResizeObserver(([entry]) => {
    const observedWidth = entry?.contentRect.width ?? element.clientWidth
    if (Math.abs(observedWidth - masonryWidth.value) < 0.5) return

    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = null
      measureMasonry(element)
    })
  })
  masonryResizeObserver.observe(element)
})
watch(galleryElement, (element) => {
  galleryResizeObserver?.disconnect()
  galleryResizeObserver = null
  if (!element) return

  measureViewport()
  if (typeof ResizeObserver === 'undefined') return

  galleryResizeObserver = new ResizeObserver(measureViewport)
  galleryResizeObserver.observe(element)
})

watch(masonryLayout, (layout) => {
  lastLayoutItems = layout.items
}, { flush: 'sync' })

watch(
  [settledMasonryLayout, masonryLayout, () => props.masonry],
  updateIndexSnapshots,
  { flush: 'post' },
)

onBeforeUnmount(() => {
  if (scrolling.value) emit('scrollChange', false)
  masonryResizeObserver?.disconnect()
  galleryResizeObserver?.disconnect()
  if (resizeFrame !== null) cancelAnimationFrame(resizeFrame)
  if (viewportFrame !== null) cancelAnimationFrame(viewportFrame)
})

defineExpose({ getScrollElement, loadIfNearBottom, prepareItemReplacement: replacement.prepareItemReplacement, cancelItemReplacement: replacement.cancelItemReplacement })
</script>

<template>
  <div class="masonry-feed-shell">
    <main
      :id="galleryId"
      ref="galleryElement"
      class="gallery-shell masonry-feed"
      :class="{ 'masonry-feed--suspended': suspended }"
      :data-layout-mode="feedLayout"
      :aria-hidden="suspended || undefined"
      :inert="suspended || undefined"
      @scroll.passive="onScroll"
      v-bind="events"
    >
      <section
        ref="masonryElement"
        class="masonry"
        :class="{ 'masonry--ready': masonryWidth > 0 }"
        :style="masonryStyle"
        aria-label="Media gallery"
      >
        <MediaCard
          v-for="({ fetchPriority, item, index, preparing, preparedStyle }) in visibleItems"
          :key="item.postId"
          class="masonry-item"
          :data-box-hit="!preparing && preview(index) || undefined"
          :preparing="preparing"
          :entering="!preparing && enteringPostIds.has(item.postId)"
          :leaving="leavingPostIds.has(item.postId)"
          :fetch-priority="fetchPriority"
          :card-footer="cardFooter"
          :card-header="cardHeader"
          :media-card="mediaCard"
          :defer-media="deferringMedia || (!preparing && !viewportIndices.has(index))" :scrolling="scrolling"
          :media-loading-deferred="deferringMedia"
          :auto-scrolling="autoScrolling"
          :in-viewport="!pausingVideos && !preparing && playableIndices.has(index)"
          :item="item"
          :position="cardPosition(item, index, items.length, preparing ? preparedStyle : itemStyle(index))"
          :interactive="!preparing"
          :layout="feedLayout"
          :media-index="mediaIndices.get(item.postId) ?? 0"
          :preview-state="replacement.previewState(item.postId, mediaIndices.get(item.postId) ?? 0)"
          :total="total"
          @activate="emit('activate', item.postId, $event)"
          @media-change="emit('mediaChange', item.postId, $event)"
          @ready="replacement.ready(item.postId, $event)"
          @error="replacement.error(item.postId, $event)"
          @media-error="replacement.failure(item.postId, $event)"
        />
      </section>
      <div v-if="masonry?.bottomSpacePx" class="masonry-bottom-space" aria-hidden="true"
        :style="{ flex: `0 0 ${masonry.bottomSpacePx}px` }" />
    </main>
    <div v-if="boxStyle" class="vibe-selection-box" aria-hidden="true" :style="boxStyle" />

    <div
      v-if="feedFooter || isLoadingMore || nextPageError || (hasNext && showLoadMore) || (!hasNext && canRetryEnd)"
      class="masonry-feed-status-overlay"
    >
      <FeedFooter
        :actions="feedFooterActions"
        :can-retry-end="canRetryEnd"
        :feed-footer="feedFooter"
        :has-error="nextPageError"
        :has-next="hasNext"
        :is-loading="isLoadingMore"
        :load-more-locked="loadMoreLocked"
        :show-load-more="showLoadMore"
        :state="state"
        @load-more="emit('loadMore')"
        @retry-end="emit('retryEnd')"
      />
    </div>

    <GalleryScrollbar
      :content-size="masonryLayout.height"
      :controls-id="galleryId"
      :scroll-element="galleryElement"
      :suspended="suspended"
      @drag-change="onScrollbarDragChange"
      @scroll-intent="onScrollIntent"
    />
  </div>
</template>
