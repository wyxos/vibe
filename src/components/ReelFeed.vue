<script setup lang="ts">
import type { MediaFailure } from '../core/mediaFailure'
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watch, type CSSProperties } from 'vue'
import { isNearFeedBottom, type ReelFeedProps } from '../core/feed'
import { mediaAssets, mediaStateKey } from '../core/mediaAsset'
import { waitsForMediaEnd } from '../core/externalPlayback'
import { transitionReelScroll } from '../core/reelScrollTransition'
import { useReelPreviewOptions } from '../core/reelPreviews'
import type { VibeItemId, VibeReelAudioState } from '../types'
import CardRegion from './CardRegion.vue'
import { createCardPositions } from './cardPosition'
import FeedFooter from './FeedFooter.vue'
import MediaCard from './MediaCard.vue'
import ReelAutoAdvanceProgress from './ReelAutoAdvanceProgress.vue'
import ReelForwardStatus from './ReelForwardStatus.vue'
import ReelPreviews from './ReelPreviews.vue'
import { provideReelControlsVisibility } from './useReelControlsVisibility'
import { useReelFullscreenChrome } from './useReelFullscreenChrome'
import { useReelPlaybackOptions } from './useReelPlaybackOptions'
import { useReelPreviewJump } from './useReelPreviewJump'
const MEDIA_TRANSITION_MS = 300
const REMOVAL_REFLOW_SUPPRESSION_MS = 250
let suppressAutomaticLoadUntil = 0
const props = withDefaults(defineProps<ReelFeedProps>(), {
  reelForward: () => ({ error: null, status: 'idle' }),
})
const emit = defineEmits<{
  activeChange: [postId: VibeItemId]
  error: [postId: VibeItemId, mediaIndex: number]
  mediaError: [postId: VibeItemId, failure: MediaFailure]
  loadMore: []
  mediaChange: [postId: VibeItemId, mediaIndex: number]
  ready: [postId: VibeItemId, mediaIndex: number]
  reelAudioChange: [state: VibeReelAudioState]
  retryEnd: []
  retryForward: []
}>()
const galleryElement = shallowRef<HTMLElement | null>(null)
const controlsActivity = provideReelControlsVisibility(() => galleryElement.value)
const fullscreen = useReelPlaybackOptions()?.fullscreen
const reelControlsElement = shallowRef<HTMLElement | null>(null)
const initialIndex = props.initialPostId === null || props.initialPostId === undefined
  ? -1
  : props.items.findIndex((item) => item.postId === props.initialPostId)
const activeIndex = shallowRef(Math.max(0, initialIndex))
const previewJump = useReelPreviewJump(galleryElement, activeIndex)
const isFooterVisible = shallowRef(false)
const isResizing = shallowRef(false)
let viewportHeight = 0
let resizeObserver: ResizeObserver | null = null
let restoreFrame: number | null = null
let resizeReleaseTimer: ReturnType<typeof setTimeout> | null = null
const trackStyle = computed<CSSProperties>(() => ({
  gridTemplateRows: `repeat(${props.items.length}, 100cqh)`,
}))
const visibleItems = computed(() => {
  const first = Math.max(0, activeIndex.value - 2)
  const last = Math.min(props.items.length - 1, activeIndex.value + 2)
  const indices = new Set([...Array.from({ length: last - first + 1 }, (_, offset) => first + offset), ...previewJump.layers.value])
  return [...indices].sort((a, b) => a - b).filter(index => props.items[index]).map(index => ({
    fetchPriority: index === activeIndex.value ? 'high' as const : 'low' as const, index, item: props.items[index]!,
  }))
})
const activePostId = computed(() => props.items[activeIndex.value]?.postId)
const activeItem = computed(() => props.items[activeIndex.value])
const { reelPreviewPlacement: placement, reelPreviewTransition: previewTransition } = useReelPreviewOptions()
const previews = computed(() => props.state?.reelPreviews && activeItem.value
  ? props.items : null)
const activeMediaIndex = computed(() => {
  const postId = activePostId.value
  return postId === undefined ? 0 : props.mediaIndices.get(postId) ?? 0
})
const activePreviewState = computed(() => {
  const postId = activePostId.value
  if (postId === undefined) return 'loading'
  return props.previewStates.get(mediaStateKey(postId, activeMediaIndex.value)) ?? 'loading'
})
const { attachFooter, attachHeader, onPointermove, region: chrome, shellStyle } = useReelFullscreenChrome({
  activity: controlsActivity, fullscreen, gallery: () => galleryElement.value,
  pinned: () => activePreviewState.value === 'error' || isFooterVisible.value,
})
const activeMediaWaitsForEnd = computed(() => (
  activePreviewState.value === 'ready'
  && activeItem.value !== undefined
  && waitsForMediaEnd(props.mediaCard, activeItem.value, activeMediaIndex.value, props.mediaSource)
))
const autoAdvanceKey = computed(() => [
  activePostId.value,
  activeMediaIndex.value,
  activeIndex.value < props.items.length - 1,
  props.loadMoreLocked,
  props.reelAutoAdvance.enabled,
  props.reelAutoAdvance.includePostItems,
  props.reelAutoAdvance.intervalMs,
].join(':'))
const autoAdvanceLabel = computed(() => {
  const item = activeItem.value
  const hasNextPostItem = Boolean(
    item
    && props.reelAutoAdvance.includePostItems
    && activeMediaIndex.value < mediaAssets(item).length - 1,
  )
  const seconds = props.reelAutoAdvance.intervalMs / 1_000
  return `Auto advance to the next ${hasNextPostItem ? 'post item' : 'post'} in ${seconds}s`
})
const showAutoAdvance = computed(() => (
  props.reelAutoAdvance.enabled
  && props.reelForward.status === 'idle'
  && activeItem.value !== undefined
  && activePreviewState.value !== 'loading'
  && !activeMediaWaitsForEnd.value
))
const showLoadMore = computed(() => !props.infiniteScroll || props.items.length <= 1)
const cardPosition = createCardPositions()
const activePositionKey = {}
const activePosition = (index: number, loadedCount: number) => cardPosition(activePositionKey, index, loadedCount)
function itemStyle(index: number): CSSProperties {
  return { gridColumn: '1', gridRow: `${(previewJump.layers.value.includes(index) ? activeIndex.value : index) + 1}` }
}
function nearestIndex(element: HTMLElement): number {
  const height = viewportHeight || element.clientHeight
  if (height <= 0 || props.items.length === 0) return 0
  return Math.min(
    props.items.length - 1,
    Math.max(0, Math.round(element.scrollTop / height)),
  )
}

function onScroll(event: Event): void {
  const element = event.currentTarget as HTMLElement | null
  if (!element || element.hasAttribute('data-preview-jump')) return
  // A fullscreen resize can queue scroll before the fullscreen or resize observers run.
  const fullscreenElement = element.ownerDocument.fullscreenElement
  if (element.clientHeight !== viewportHeight || (fullscreen && fullscreen.value !== Boolean(fullscreenElement?.contains(element)))) return
  const height = viewportHeight
  const lastItemAnchor = Math.max(0, props.items.length - 1) * height
  isFooterVisible.value = props.items.length > 0
    && element.scrollTop > lastItemAnchor + 1

  if (!isResizing.value && !element.hasAttribute('data-transitioning')) activeIndex.value = nearestIndex(element)
  if (Date.now() >= suppressAutomaticLoadUntil
    && !props.loadMoreLocked && props.infiniteScroll && isNearFeedBottom(element)) {
    emit('loadMore')
  }
}

function restoreActiveItem(): void {
  const element = galleryElement.value
  if (!element) return
  isFooterVisible.value = false
  setResizeState(true)
  viewportHeight = element.clientHeight
  element.scrollTop = activeIndex.value * viewportHeight

  if (restoreFrame !== null) cancelAnimationFrame(restoreFrame)
  restoreFrame = requestAnimationFrame(() => {
    element.scrollTop = activeIndex.value * element.clientHeight
    viewportHeight = element.clientHeight
    restoreFrame = null
  })

  scheduleResizeRelease()
}

function scheduleResizeRelease(): void {
  if (resizeReleaseTimer !== null) clearTimeout(resizeReleaseTimer)

  resizeReleaseTimer = setTimeout(() => {
    resizeReleaseTimer = null
    const element = galleryElement.value
    if (element) {
      viewportHeight = element.clientHeight
      element.scrollTop = activeIndex.value * viewportHeight
    }
    setResizeState(false)
  }, 120)
}

function beginResize(): void {
  previewJump.stop()
  setResizeState(true)
  const element = galleryElement.value
  if (element) {
    viewportHeight = element.clientHeight
    element.scrollTop = activeIndex.value * viewportHeight
  }
  scheduleResizeRelease()
}

function setResizeState(resizing: boolean): void {
  isResizing.value = resizing
  galleryElement.value?.toggleAttribute('data-resizing', resizing)
}

function loadIfNearBottom(): void {
  const element = galleryElement.value
  if (Date.now() >= suppressAutomaticLoadUntil
    && !props.loadMoreLocked && element && isNearFeedBottom(element)) emit('loadMore')
}

watch(() => props.items.length, (count, previous) => {
  if (count > 0 && count < previous) suppressAutomaticLoadUntil = Date.now()
    + REMOVAL_REFLOW_SUPPRESSION_MS
})

function changeActiveMedia(direction: -1 | 1): boolean {
  const item = activeItem.value
  if (!item) return false

  const mediaCount = mediaAssets(item).length
  if (mediaCount <= 1) return false

  const nextIndex = (activeMediaIndex.value + direction + mediaCount) % mediaCount
  emit('mediaChange', item.postId, nextIndex)
  return true
}

function moveActivePost(direction: -1 | 1): boolean {
  const nextIndex = activeIndex.value + direction
  if (!galleryElement.value || nextIndex < 0 || nextIndex >= props.items.length) return false

  advanceToPost(nextIndex)
  return true
}

function navigateToItem(postId: VibeItemId, mediaIndex: number): boolean {
  const index = props.items.findIndex((item) => item.postId === postId)
  const item = props.items[index]
  if (!galleryElement.value || !item || mediaIndex < 0 || mediaIndex > item.items.length) {
    return false
  }

  if ((props.mediaIndices.get(postId) ?? 0) !== mediaIndex) {
    emit('mediaChange', postId, mediaIndex)
  }
  if (index !== activeIndex.value) advanceToPost(index)
  return true
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function scrollToPost(index: number): Promise<void> {
  previewJump.stop()
  const element = galleryElement.value
  if (!element) return Promise.resolve()

  activeIndex.value = index
  return transitionReelScroll(element, () => index * element.clientHeight, prefersReducedMotion())
}

function advanceToPost(index: number): void {
  void scrollToPost(index)
}
async function transitionActivePost(postId: VibeItemId): Promise<boolean> {
  const index = props.items.findIndex((item) => item.postId === postId)
  if (index < 0 || index === activeIndex.value) return false
  await scrollToPost(index)
  return true
}
function selectPreview(postId: VibeItemId) {
  galleryElement.value?.focus({ preventScroll: true })
  const index = props.items.findIndex(item => item.postId === postId)
  const style = typeof previewTransition === 'function' ? previewTransition() : previewTransition
  isFooterVisible.value = false
  if (index >= 0) void previewJump.jump(index, style !== 'none' && !prefersReducedMotion())
}
async function transitionActiveMedia(direction: -1 | 1): Promise<boolean> {
  if (!changeActiveMedia(direction)) return false
  if (!prefersReducedMotion()) {
    await new Promise((resolve) => setTimeout(resolve, MEDIA_TRANSITION_MS))
  }
  return true
}

function onAutoAdvanceComplete(): void {
  if (!props.reelAutoAdvance.enabled) return
  const item = activeItem.value
  if (!item) return

  if (
    props.reelAutoAdvance.includePostItems
    && activeMediaIndex.value < mediaAssets(item).length - 1
  ) {
    emit('mediaChange', item.postId, activeMediaIndex.value + 1)
    return
  }

  const nextIndex = activeIndex.value + 1
  const nextItem = props.items[nextIndex]
  if (!nextItem) {
    if (props.hasNext && props.infiniteScroll && !props.loadMoreLocked) emit('loadMore')
    return
  }

  if (
    props.reelAutoAdvance.includePostItems
    && (props.mediaIndices.get(nextItem.postId) ?? 0) !== 0
  ) emit('mediaChange', nextItem.postId, 0)
  advanceToPost(nextIndex)
}

function onMediaEnded(postId: VibeItemId, mediaIndex: number): void {
  if (
    !props.reelAutoAdvance.enabled
    || postId !== activePostId.value
    || mediaIndex !== activeMediaIndex.value
    || !activeMediaWaitsForEnd.value
  ) return

  onAutoAdvanceComplete()
}

watch(galleryElement, (element) => {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!element) return

  viewportHeight = element.clientHeight
  if (typeof ResizeObserver === 'undefined') return

  resizeObserver = new ResizeObserver(() => {
    if (element.clientHeight !== viewportHeight) restoreActiveItem()
  })
  resizeObserver.observe(element)
})

watch(
  () => props.items.length,
  async (length) => {
    previewJump.stop()
    const requestedPostId = props.initialPostId
    const requestedIndex = requestedPostId === null || requestedPostId === undefined
      ? -1
      : props.items.findIndex(({ postId }) => postId === requestedPostId)
    activeIndex.value = requestedIndex >= 0
      ? requestedIndex
      : Math.min(activeIndex.value, Math.max(0, length - 1))
    await nextTick()
    restoreActiveItem()
  },
)

watch(activePostId, (postId) => {
  if (postId !== undefined) emit('activeChange', postId)
}, { immediate: true })

if (fullscreen) watch(fullscreen, beginResize, { flush: 'sync' })
onMounted(() => {
  window.addEventListener('resize', beginResize)
  window.addEventListener('orientationchange', beginResize)
  if (initialIndex >= 0) void nextTick(restoreActiveItem)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', beginResize)
  window.removeEventListener('orientationchange', beginResize)
  resizeObserver?.disconnect()
  if (restoreFrame !== null) cancelAnimationFrame(restoreFrame)
  if (resizeReleaseTimer !== null) clearTimeout(resizeReleaseTimer)
})
defineExpose({
  activeIndex, activePostId, changeActiveMedia, loadIfNearBottom, moveActivePost,
  navigateToItem, transitionActiveMedia, transitionActivePost,
})
</script>
<template>
  <main
    class="reel-shell"
    :class="{
      'reel-shell--has-footer': Boolean(cardFooter),
      'reel-shell--has-header': Boolean(cardHeader),
    }"
    :style="shellStyle" data-layout-mode="reel" @pointermove="onPointermove">
    <CardRegion
      v-if="cardHeader && activeItem && reelForward.status === 'idle'"
      :ref="attachHeader" v-bind="chrome" :item="activeItem"
      layout="reel"
      :position="activePosition(activeIndex, items.length)"
      :media-index="activeMediaIndex"
      :media-source="mediaSource"
      placement="header"
      :region="cardHeader"
      :style="mediaCard?.header"
      :total="total"
    />

    <div class="reel-viewport" :data-preview-placement="typeof placement === 'function' ? placement() : placement ?? 'right'">
      <div
        ref="galleryElement"
        class="gallery-shell reel-feed"
        tabindex="-1"
        :data-active-post-id="activePostId"
        :data-active-media-index="activeMediaIndex"
        @scroll.passive="onScroll"
      >
        <ReelForwardStatus
          v-if="reelForward.status !== 'idle'"
          :status="reelForward.status"
          :manual="hasNext && !infiniteScroll && !loadMoreLocked"
          :locked="loadMoreLocked"
          @retry="emit('retryForward')"
        />
        <section
          v-else
          class="reel-track"
          :style="trackStyle"
          aria-label="Media gallery"
        >
          <MediaCard
            v-for="({ fetchPriority, item, index }) in visibleItems"
            :key="item.postId"
            :active="index === activeIndex && !isFooterVisible"
            :advance-on-media-end="props.reelAutoAdvance.enabled && index === activeIndex"
            class="reel-item" :data-reel-index="index" :data-preview-layer="previewJump.layers.value.includes(index) || undefined"
            :entering="false"
            :fetch-priority="fetchPriority"
            :item="item"
            :position="cardPosition(item, index, items.length, itemStyle(index))"
            :media-card="mediaCard"
            layout="reel"
            :media-index="mediaIndices.get(item.postId) ?? 0"
            :media-source="mediaSource"
            :preview-state="previewStates.get(mediaStateKey(
              item.postId,
              mediaIndices.get(item.postId) ?? 0,
            )) ?? 'loading'"
            :reel-controls-target="reelControlsElement"
            :reel-audio-state="reelAudioState"
            stationary-reel-controls
            :total="total"
            @media-change="emit('mediaChange', item.postId, $event)"
            @ended="onMediaEnded(item.postId, $event)"
            @ready="emit('ready', item.postId, $event)"
            @reel-audio-change="emit('reelAudioChange', $event)"
            @error="emit('error', item.postId, $event)"
            @media-error="emit('mediaError', item.postId, $event)"
          />
        </section>
        <FeedFooter
          v-if="reelForward.status === 'idle'"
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
      <div
        ref="reelControlsElement"
        class="reel-media-controls-host"
        data-test="reel-media-controls-host"
      />
      <Transition name="vibe-reel-previews">
        <ReelPreviews v-if="previews && state" :items="previews" :active-index="activeIndex"
          :state="state" :can-retry-end="canRetryEnd"
          @select="selectPreview" @load-more="emit('loadMore')" @retry-end="emit('retryEnd')" />
      </Transition>
    </div>

    <CardRegion
      v-if="cardFooter && activeItem && reelForward.status === 'idle'"
      :ref="attachFooter" v-bind="chrome" :item="activeItem"
      layout="reel"
      :position="activePosition(activeIndex, items.length)"
      :media-index="activeMediaIndex"
      :media-source="mediaSource"
      placement="footer"
      :region="cardFooter"
      :style="mediaCard?.footer"
      :total="total"
    />

    <ReelAutoAdvanceProgress
      v-if="showAutoAdvance"
      :key="autoAdvanceKey"
      :duration-ms="reelAutoAdvance.intervalMs"
      :label="autoAdvanceLabel"
      @complete="onAutoAdvanceComplete"
    />
  </main>
</template>
