export interface VibeMasonryOverscanOptions {
  maximumPx?: number
  minimumPx?: number
  viewportMultiplier?: number
}

export interface VibeMasonryScrollMediaOptions {
  /** Pause visible videos on their current frame while the user scrolls. Defaults to true. */
  pauseVideos?: boolean
  /**
   * Hold new media sources, video preloading, grouped-post preloading and
   * visibility callbacks until the scroll settles. Defaults to true.
   */
  deferMediaLoading?: boolean
}

export interface VibeMasonryAutoScrollMediaOptions {
  /**
   * Play only videos whose card is fully in view while auto-scroll runs.
   * Partly visible videos keep loading but wait on their current frame. Defaults to true.
   */
  fullyVisibleVideosOnly?: boolean
}

export interface VibeMasonryOptions {
  /** Extra scrollable space after the cards, in CSS pixels. Defaults to zero. */
  bottomSpacePx?: number
  /** Media behavior during wheel, touch, keyboard and scrollbar scrolling. Auto-scroll is unaffected. */
  duringScroll?: VibeMasonryScrollMediaOptions
  /** Media behavior while auto-scroll runs. */
  duringAutoScroll?: VibeMasonryAutoScrollMediaOptions
  /** Remaining scroll distance that triggers pagination. Defaults to 240. */
  loadMoreThresholdPx?: number
  minColumnWidth?: number
  overscan?: VibeMasonryOverscanOptions
}

export const DEFAULT_MASONRY_MIN_COLUMN_WIDTH = 240
export const DEFAULT_MASONRY_OVERSCAN_MINIMUM_PX = 800
export const DEFAULT_MASONRY_OVERSCAN_VIEWPORT_MULTIPLIER = 1.5

export function resolveMasonryMinColumnWidth(
  options: VibeMasonryOptions | undefined,
): number {
  return options?.minColumnWidth ?? DEFAULT_MASONRY_MIN_COLUMN_WIDTH
}

export function resolveMasonryScrollMedia(
  options: VibeMasonryOptions | undefined,
): Required<VibeMasonryScrollMediaOptions> {
  return {
    pauseVideos: options?.duringScroll?.pauseVideos ?? true,
    deferMediaLoading: options?.duringScroll?.deferMediaLoading ?? true,
  }
}

export function resolveMasonryAutoScrollMedia(
  options: VibeMasonryOptions | undefined,
): Required<VibeMasonryAutoScrollMediaOptions> {
  return { fullyVisibleVideosOnly: options?.duringAutoScroll?.fullyVisibleVideosOnly ?? true }
}

export function resolveMasonryOverscan(
  options: VibeMasonryOptions | undefined,
  viewportHeight: number,
): number {
  const minimum = options?.overscan?.minimumPx
    ?? DEFAULT_MASONRY_OVERSCAN_MINIMUM_PX
  const multiplier = options?.overscan?.viewportMultiplier
    ?? DEFAULT_MASONRY_OVERSCAN_VIEWPORT_MULTIPLIER
  const uncapped = Math.max(minimum, viewportHeight * multiplier)
  const maximum = options?.overscan?.maximumPx
  return maximum === undefined ? uncapped : Math.min(uncapped, maximum)
}

export function validateMasonryOptions(options?: VibeMasonryOptions): void {
  for (const property of ['bottomSpacePx', 'loadMoreThresholdPx'] as const) {
    const value = options?.[property]
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new TypeError(`Vibe masonry ${property} must be a finite non-negative number.`)
    }
  }
  if (options?.minColumnWidth !== undefined
    && (!Number.isFinite(options.minColumnWidth) || options.minColumnWidth <= 0)) {
    throw new TypeError(
      'Vibe masonry minColumnWidth must be a positive number.',
    )
  }

  for (const property of ['pauseVideos', 'deferMediaLoading'] as const) {
    const value = options?.duringScroll?.[property]
    if (value !== undefined && typeof value !== 'boolean') {
      throw new TypeError(`Vibe masonry duringScroll.${property} must be a boolean.`)
    }
  }

  const fullyVisibleVideosOnly = options?.duringAutoScroll?.fullyVisibleVideosOnly
  if (fullyVisibleVideosOnly !== undefined && typeof fullyVisibleVideosOnly !== 'boolean') {
    throw new TypeError('Vibe masonry duringAutoScroll.fullyVisibleVideosOnly must be a boolean.')
  }

  const overscan = options?.overscan
  if (!overscan) return

  for (const [property, value] of [
    ['maximumPx', overscan.maximumPx],
    ['minimumPx', overscan.minimumPx],
    ['viewportMultiplier', overscan.viewportMultiplier],
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new TypeError(
        `Vibe masonry overscan ${property} must be a non-negative number.`,
      )
    }
  }
  if (overscan.maximumPx !== undefined
    && overscan.minimumPx !== undefined
    && overscan.maximumPx < overscan.minimumPx) {
    throw new TypeError(
      'Vibe masonry overscan maximumPx must be greater than or equal to minimumPx.',
    )
  }
}
