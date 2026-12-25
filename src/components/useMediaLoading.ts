import { computed, nextTick, onBeforeUnmount, watch, type ShallowRef } from 'vue'

import { isTimedMedia, resolveMediaType } from '../core/mediaType'
import type { VibeLayout, VibeMediaType } from '../types'
import { emitMediaPlaybackDiagnostic } from './mediaPlaybackDiagnostic'

interface MediaLoadingOptions {
  active: () => boolean | undefined
  fetchPriority: () => 'high' | 'low'
  layout: () => VibeLayout
  mediaSource: () => string
  mediaType: () => VibeMediaType | undefined
  mediaElement: ShallowRef<HTMLMediaElement | null>
  onLoadRequestChange: () => void
  playbackAllowed: () => boolean
  preparing?: () => boolean
  scrolling?: () => boolean
}

export function useMediaLoading(options: MediaLoadingOptions) {
  const mediaIsTimed = computed(() => isTimedMedia(options.mediaType(), options.mediaSource()))
  const imageLoading = computed(() => (
    options.layout() !== 'reel' && options.fetchPriority() === 'low'
      ? 'lazy' as const
      : 'eager' as const
  ))
  const timedMediaPreload = computed(() => {
    if (options.scrolling?.()) return 'none' as const
    if (options.preparing?.()) return 'auto' as const
    if (options.layout() === 'reel' && !options.active()) return 'none' as const
    if (options.fetchPriority() === 'high') return 'auto' as const
    return options.layout() !== 'reel' ? 'none' as const : 'metadata' as const
  })

  const loadRequested = computed(() => {
    const type = resolveMediaType(options.mediaType(), options.mediaSource())
    // Audio outside the reel shows only its cover image.
    if (type === 'image' || (type === 'audio' && options.layout() !== 'reel')) {
      return imageLoading.value === 'eager'
    }
    return timedMediaPreload.value !== 'none' || options.playbackAllowed()
  })
  watch(loadRequested, () => options.onLoadRequestChange(), { flush: 'post' })

  watch(timedMediaPreload, (preload, previous) => {
    if (previous !== 'none' || preload === 'none') return
    void nextTick(() => {
      const media = options.mediaElement.value
      // play() selects/loads an active source itself, even from preload=none.
      // A second load() resets that selection and aborts its pending play
      // promise. Recheck after the DOM flush in case activation followed the
      // preload change in this same turn; background preloading still loads.
      if (!media || options.playbackAllowed() || timedMediaPreload.value === 'none') return
      emitMediaPlaybackDiagnostic(media, 'load-requested')
      media.load()
    })
  })

  onBeforeUnmount(() => {
    const media = options.mediaElement.value
    if (!options.preparing?.() || !media) return
    media.pause()
    media.removeAttribute('src')
    media.load()
  })

  return { imageLoading, loadRequested, mediaIsTimed, timedMediaPreload }
}
