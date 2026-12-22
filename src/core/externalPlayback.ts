import type { VibeItem, VibeMediaCardOptions, VibeMediaOverlayProps, VibeMediaSource } from '../types'
import { mediaAssetAt, mediaPlaybackVariantForSource } from './mediaAsset'
import type { VibeExternalPlayback } from './mediaCardOptions'
import { isTimedMedia, resolveMediaType } from './mediaType'

/** Playback supplied by the consumer. Media that Vibe plays itself never uses it. */
export function externalPlayback(
  mediaCard: VibeMediaCardOptions | undefined,
  media: VibeMediaOverlayProps,
): VibeExternalPlayback | undefined {
  const variant = mediaPlaybackVariantForSource(media.mediaItem, media.mediaSource)
  return resolveMediaType(variant.type, variant.src) === 'image'
    ? mediaCard?.controls?.playback?.(media)
    : undefined
}

/** Whether auto-advance follows the end of this media instead of the image countdown. */
export function waitsForMediaEnd(
  mediaCard: VibeMediaCardOptions | undefined,
  item: VibeItem,
  mediaIndex: number,
  mediaSource: VibeMediaSource = 'preview',
): boolean {
  const mediaItem = mediaAssetAt(item, mediaIndex)
  const variant = mediaPlaybackVariantForSource(mediaItem, mediaSource)
  return isTimedMedia(variant.type, variant.src)
    || Boolean(externalPlayback(mediaCard, { item, mediaIndex, mediaItem, mediaSource }))
}
