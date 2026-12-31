import { computed, shallowRef, watch, type Ref } from 'vue'

import type {
  VibeExternalPlayback,
  VibeLayout,
  VibeMediaCardOptions,
  VibeReelAudioState,
} from '../types'
import { useMediaCardAudio } from './useMediaCardAudio'
import { useReelTimedMediaActivity } from './useReelVideoActivity'
import { emitMediaPlaybackDiagnostic } from './mediaPlaybackDiagnostic'

interface TimedMediaCardOptions {
  active: () => boolean | undefined
  external?: () => VibeExternalPlayback | undefined
  inViewport: () => boolean
  layout: () => VibeLayout
  mediaCard: () => VibeMediaCardOptions | undefined
  mediaElement: Ref<HTMLMediaElement | null>
  onAudioChange: (state: VibeReelAudioState) => void
  onEnded: () => void
  onReady: (event: Event) => void
  reelAudioState: () => VibeReelAudioState | undefined
}

function finiteMediaValue(value: number): number {
  return Number.isFinite(value) ? Math.max(0, value) : 0
}

export function useTimedMediaCard(options: TimedMediaCardOptions) {
  const currentTime = shallowRef(0)
  const duration = shallowRef(0)
  const isPlaying = shallowRef(false)
  const playbackRate = shallowRef(1)
  const {
    apply: applyAudioState,
    setVolume,
    sync: syncAudioState,
    toggleMute,
    videoIsMuted: isMuted,
    videoVolume: volume,
  } = useMediaCardAudio({
    active: options.active,
    layout: options.layout,
    mediaCard: options.mediaCard,
    mediaElement: options.mediaElement,
    onChange: options.onAudioChange,
    reelAudioState: options.reelAudioState,
  })
  const {
    effectiveMuted,
    onPlaying,
    playbackAllowed,
  } = useReelTimedMediaActivity({
    active: options.active,
    inViewport: options.inViewport,
    layout: options.layout,
    mediaElement: options.mediaElement,
    mediaIsMuted: isMuted,
    mediaIsPlaying: isPlaying,
    onPaused: syncClock,
  })

  function syncClock(media: HTMLMediaElement): void {
    currentTime.value = finiteMediaValue(media.currentTime)
    duration.value = finiteMediaValue(media.duration)
  }

  function sync(event?: Event): void {
    const media = (event?.currentTarget as HTMLMediaElement | null)
      ?? options.mediaElement.value
    if (!media) return
    syncClock(media)
    playbackRate.value = media.playbackRate
    syncAudioState(media, playbackAllowed.value)
  }

  function onLoadedMetadata(event: Event): void {
    applyAudioState()
    sync(event)
    options.onReady(event)
  }

  // Browsers pause media as it ends. That is no pause to act on: the consumer may restart it.
  function onPause(event: Event): void {
    if (!(event.currentTarget as HTMLMediaElement).ended) isPlaying.value = false
  }

  function onEnded(event: Event): void {
    if ((event.currentTarget as HTMLMediaElement).paused) isPlaying.value = false
    options.onEnded()
  }

  function seek(time: number): void {
    const external = options.external?.()
    if (external) {
      if (Number.isFinite(time)) external.seek(Math.min(finiteMediaValue(external.duration), Math.max(0, time)))
      return
    }
    const media = options.mediaElement.value
    if (!media || !Number.isFinite(time)) return
    media.currentTime = Math.min(finiteMediaValue(media.duration), Math.max(0, time))
    currentTime.value = media.currentTime
  }
  function setPlaybackRate(rate: number): void {
    const media = options.mediaElement.value
    if (!media || !Number.isFinite(rate) || rate < 0.25 || rate > 4) return
    media.playbackRate = rate
    playbackRate.value = rate
  }

  async function togglePlayback(): Promise<void> {
    const external = options.external?.()
    if (external) {
      if (!external.loading) external.togglePlayback()
      return
    }
    const media = options.mediaElement.value
    if (!media || !playbackAllowed.value) return
    if (isPlaying.value) {
      media.pause()
      return
    }
    try {
      emitMediaPlaybackDiagnostic(media, 'play-requested')
      await media.play()
      emitMediaPlaybackDiagnostic(media, 'play-resolved')
    } catch (error) {
      emitMediaPlaybackDiagnostic(media, 'play-rejected', error)
      isPlaying.value = false
    }
  }

  watch(options.mediaElement, () => {
    currentTime.value = 0
    duration.value = 0
    isPlaying.value = false
    playbackRate.value = 1
  }, { flush: 'sync' })

  watch(() => options.external?.()?.ended === true, (ended) => { if (ended) options.onEnded() })

  return {
    currentTime: computed(() => options.external?.()?.currentTime ?? currentTime.value),
    duration: computed(() => options.external?.()?.duration ?? duration.value),
    effectiveMuted,
    isMuted,
    isPlaying: computed({
      get: () => options.external?.()?.playing ?? isPlaying.value,
      set: (playing) => { isPlaying.value = playing },
    }),
    onEnded,
    onLoadedMetadata,
    onPause,
    onPlaying,
    playbackAllowed,
    playbackRate,
    seek,
    setVolume,
    setPlaybackRate,
    sync,
    toggleMute,
    togglePlayback,
    volume,
  }
}
