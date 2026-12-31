<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import type { VibeItemId, VibeLayout, VibeMediaControlsOptions, VibeMediaOverlayProps } from '../types'
import MediaControls from './MediaControls.vue'
import { useReelControlsVisibility } from './useReelControlsVisibility'

const props = defineProps<{
  visible: boolean
  identity: string
  stationary: boolean
  target?: HTMLElement | null
  postId: VibeItemId
  currentTime: number
  duration: number
  layout: VibeLayout
  mediaType: 'audio' | 'video' | 'image'
  muted: boolean
  playing: boolean
  loading?: boolean
  playbackRate: number
  volume: number
  options?: VibeMediaControlsOptions
  context: VibeMediaOverlayProps
}>()
const emit = defineEmits<{
  seek: [time: number]
  toggleMute: []
  togglePlayback: []
  playbackRateChange: [rate: number]
  volumeChange: [volume: number]
}>()
const activity = useReelControlsVisibility()
const paused = computed(() => props.visible && props.layout === 'reel' && props.mediaType !== 'image' && !props.playing)
const hidden = computed(() => props.layout === 'reel' && activity.hidden.value && !paused.value)
const playbackHold = Symbol('paused-playback')
function resume() {
  activity.paused.delete(playbackHold)
  activity.release(playbackHold)
}
watch([paused, () => props.identity, () => props.playing], ([isPaused, identity], previous) => {
  if (isPaused) {
    activity.paused.add(playbackHold)
    activity.hold(playbackHold, previous?.[2] === true && previous[1] === identity)
  } else resume()
}, { immediate: true })
onBeforeUnmount(resume)
const actions = computed(() => props.visible && props.layout === 'reel'
  ? props.options?.actions?.(props.context)
  : undefined)
watch([() => props.visible, () => props.identity], ([visible]) => {
  activity.resetInteraction()
  if (visible && props.layout === 'reel') activity.ready()
}, { immediate: true })
function reveal(event: PointerEvent) {
  if (props.layout === 'reel' && activity.pointerMoved(event)) activity.reveal()
}
</script>

<template>
  <Teleport :disabled="!stationary || !target" :to="target ?? 'body'">
    <Transition name="vibe-reel-media-controls" :css="stationary">
      <MediaControls
        v-if="visible" :key="identity"
        :class="{ 'media-controls--idle-hidden': hidden }"
        :inert="hidden || undefined" :aria-hidden="hidden || undefined"
        :data-control-post-id="stationary ? postId : undefined"
        :current-time="currentTime" :duration="duration" :layout="layout"
        :media-type="mediaType" :muted="muted" :playing="playing" :loading="loading"
        :playback-rate="playbackRate" :volume="volume"
        :options="options" :actions="actions" :media="context"
        @pointermove="reveal" @pointerdown="activity.onPointerDown"
        @focusin="activity.onFocusIn" @focusout="activity.onFocusOut"
        @interaction-change="activity.onInteractionChange"
        @playback-rate-change="emit('playbackRateChange', $event)"
        @seek="emit('seek', $event)" @toggle-mute="emit('toggleMute')"
        @toggle-playback="emit('togglePlayback')" @volume-change="emit('volumeChange', $event)"
      />
    </Transition>
  </Teleport>
</template>
