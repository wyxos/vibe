import { computed, shallowRef, watch } from 'vue'

import { audioCoverVariant } from '../core/mediaAsset'
import type { VibeItemId, VibeMediaAsset } from '../types'

interface AudioCoverOptions {
  mediaIndex: () => number
  mediaItem: () => VibeMediaAsset
  onFailed: (src: string) => void
  postId: () => VibeItemId
}

export function useAudioCover(options: AudioCoverOptions) {
  const cover = computed(() => audioCoverVariant(options.mediaItem()))
  const identity = computed(() => `${options.postId()}:${options.mediaIndex()}:${cover.value?.src ?? ''}`)
  const failed = shallowRef(false)
  const visible = computed(() => failed.value ? null : cover.value)

  watch(identity, () => { failed.value = false })

  function onError(event: Event): void {
    const target = event.currentTarget as HTMLImageElement
    if (target.dataset.coverIdentity !== identity.value || failed.value) return
    const src = cover.value?.src ?? ''
    failed.value = true
    options.onFailed(src)
  }

  return { identity, onError, visible }
}
