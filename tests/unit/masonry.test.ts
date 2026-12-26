import { describe, expect, it } from 'vitest'

import {
  calculateFullyVisibleMasonryIndices,
  calculateMasonryEntryOffset,
  calculateMasonryLayout,
  calculateVisibleMasonryIndices,
  continueMasonryLayout,
  projectMasonryLayout,
  type MasonryMediaDimensions,
} from '@/core/masonry'

function media(width: number | null, height: number | null): MasonryMediaDimensions {
  return {
    width,
    height,
    preview: { width, height },
  }
}

describe('calculated masonry layout', () => {
  it('fills a row in order when its cards differ by a fraction of a pixel', () => {
    // Nine columns of 16:9 video, two of them encoded a little taller.
    const row = [3, 6]
    const cards = Array.from({ length: 16 }, (_, index) => row.includes(index) ? media(1920, 1088) : media(1920, 1080))
    const options = { gap: 12, minColumnWidth: 300 }
    const layout = calculateMasonryLayout(cards, 2900, options)
    expect(layout.columns).toBe(9)
    const step = layout.items[1]!.x
    expect(layout.items.map(({ x }) => Math.round(x / step))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2, 3, 4, 5, 6])
    // Each card still sits exactly under the one above it.
    expect(layout.items[12]!.y).toBe(layout.items[3]!.height + options.gap)
    expect(continueMasonryLayout(cards, 2900, options, layout, 10)).toEqual(layout)
  })

  it('still prefers a column that is visibly shorter', () => {
    const layout = calculateMasonryLayout([media(100, 100), media(100, 90), media(100, 100)], 210, { gap: 10, minColumnWidth: 100 })
    expect(layout.items[2]!.x).toBe(110)
  })

  it('returns only items intersecting the viewport and overscan', () => {
    const indices = calculateVisibleMasonryIndices([
      { x: 0, y: 0, width: 100, height: 200 },
      { x: 110, y: 0, width: 100, height: 100 },
      { x: 110, y: 110, width: 100, height: 100 },
      { x: 0, y: 210, width: 100, height: 100 },
      { x: 110, y: 220, width: 100, height: 100 },
    ], {
      scrollTop: 205,
      viewportHeight: 10,
      overscan: 0,
    })

    expect(indices).toEqual([2, 3])
  })

  it('excludes items that only touch a viewport boundary', () => {
    expect(calculateVisibleMasonryIndices([
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 0, y: 100, width: 100, height: 100 },
      { x: 0, y: 200, width: 100, height: 100 },
    ], {
      scrollTop: 100,
      viewportHeight: 100,
      overscan: 0,
    })).toEqual([1])
  })

  it('requires the full height of cards that fit inside the viewport', () => {
    const positions = [
      { x: 0, y: 100, width: 100, height: 200 },
      { x: 0, y: 250, width: 100, height: 200 },
    ]

    expect(calculateFullyVisibleMasonryIndices(
      positions,
      [0, 1],
      { scrollTop: 100, viewportHeight: 300 },
    )).toEqual([0])
  })

  it('requires 80 percent of attainable height for cards taller than the viewport', () => {
    const positions = [
      { x: 0, y: -100, width: 100, height: 1_000 },
    ]

    expect(calculateFullyVisibleMasonryIndices(
      positions,
      [0],
      { scrollTop: -200, viewportHeight: 500 },
    )).toEqual([0])
    expect(calculateFullyVisibleMasonryIndices(
      positions,
      [0],
      { scrollTop: -201, viewportHeight: 500 },
    )).toEqual([])
  })

  it('offsets the entering layout below the full container', () => {
    expect(calculateMasonryEntryOffset({
      containerHeight: 700,
      gap: 10,
    })).toBe(710)

    expect(calculateMasonryEntryOffset({
      containerHeight: -1,
      gap: -1,
    })).toBe(0)
  })

  it('places each item in the current shortest column', () => {
    const layout = calculateMasonryLayout(
      [media(100, 200), media(100, 100), media(100, 100), media(100, 100)],
      500,
      { gap: 10, minColumnWidth: 200 },
    )

    expect(layout.columns).toBe(2)
    expect(layout.items).toEqual([
      { x: 0, y: 0, width: 245, height: 490 },
      { x: 255, y: 0, width: 245, height: 245 },
      { x: 255, y: 255, width: 245, height: 245 },
      { x: 0, y: 500, width: 245, height: 245 },
    ])
    expect(layout.height).toBe(745)
  })

  it('uses one column below the target column width', () => {
    const layout = calculateMasonryLayout(
      [media(100, 100), media(100, 200)],
      230,
      { gap: 6, minColumnWidth: 240 },
    )

    expect(layout.columns).toBe(1)
    expect(layout.items[1]).toEqual({
      x: 0,
      y: 236,
      width: 230,
      height: 460,
    })
    expect(layout.height).toBe(696)
  })

  it('uses a configured minimum column width across desktop widths', () => {
    const mediaItems = Array.from({ length: 12 }, () => media(100, 100))

    expect(calculateMasonryLayout(
      mediaItems,
      1_920,
      { gap: 10, minColumnWidth: 240 },
    ).columns).toBe(7)
    expect(calculateMasonryLayout(
      mediaItems,
      1_920,
      { gap: 10, minColumnWidth: 400 },
    ).columns).toBe(4)
    expect(calculateMasonryLayout(
      mediaItems,
      5_120,
      { gap: 10, minColumnWidth: 400 },
    ).columns).toBe(12)
  })

  it('falls back to a square when dimensions are unavailable', () => {
    const layout = calculateMasonryLayout(
      [media(null, null)],
      320,
      { gap: 8, minColumnWidth: 240 },
    )

    expect(layout.items[0]).toEqual({
      x: 0,
      y: 0,
      width: 320,
      height: 320,
    })
  })

  it.each([
    { height: 640, label: 'landscape', width: 960 },
    { height: 960, label: 'portrait', width: 640 },
    { height: 800, label: 'square', width: 800 },
  ])('uses supplied local dimensions for $label media', ({ height, width }) => {
    const layout = calculateMasonryLayout(
      [{
        height,
        preview: { height: null, width: null },
        width,
      }],
      320,
      { gap: 8, minColumnWidth: 240 },
    )

    expect(layout.items[0]?.height).toBe(320 * (height / width))
  })

  it('prefers authoritative preview dimensions when supplied', () => {
    const layout = calculateMasonryLayout(
      [{
        height: 1_200,
        preview: { height: 450, width: 900 },
        width: 600,
      }],
      320,
      { gap: 8, minColumnWidth: 240 },
    )

    expect(layout.items[0]?.height).toBe(160)
  })

  it('adds deterministic in-flow chrome to each media height', () => {
    const layout = calculateMasonryLayout(
      [media(100, 100), media(100, 200)],
      320,
      { additionalHeight: 88, gap: 8, minColumnWidth: 320 },
    )

    expect(layout.items).toEqual([
      { x: 0, y: 0, width: 320, height: 408 },
      { x: 0, y: 416, width: 320, height: 728 },
    ])
    expect(layout.height).toBe(1144)
  })

  it('continues packing from a prefix after an item is removed', () => {
    const mediaItems = Array.from({ length: 12 }, (_, index) => media(
      100,
      80 + ((index % 5) * 40),
    ))
    const options = { gap: 10, minColumnWidth: 200 }
    const full = calculateMasonryLayout(mediaItems, 500, options)

    ;[0, 1, 5, 11].forEach((removed) => {
      const remaining = mediaItems.filter((_, index) => index !== removed)
      const previous = calculateMasonryLayout(mediaItems, 500, options)
      expect(continueMasonryLayout(
        remaining,
        500,
        options,
        previous,
        removed,
      )).toEqual(calculateMasonryLayout(remaining, 500, options))
    })

    expect(continueMasonryLayout(mediaItems, 500, options, full, 0))
      .toEqual(full)
  })

  it('keeps packing through mounted cards after the prefix already fills the viewport', () => {
    const mediaItems = Array.from({ length: 40 }, (_, index) => media(
      800,
      1_200 + ((index % 4) * 200),
    ))
    const options = { additionalHeight: 70, gap: 6, minColumnWidth: 320 }
    const previous = calculateMasonryLayout(mediaItems, 1_400, options)
    const remaining = mediaItems.filter((_, index) => index !== 4)
    const full = calculateMasonryLayout(remaining, 1_400, options)
    const stopped = continueMasonryLayout(
      remaining,
      1_400,
      options,
      previous,
      4,
      { untilBottom: 800 },
    )
    const throughMounted = continueMasonryLayout(
      remaining,
      1_400,
      options,
      previous,
      4,
      { throughIndex: 23, untilBottom: 800 },
    )

    expect(stopped.items.length).toBeLessThan(24)
    expect(throughMounted.items.slice(0, 24)).toEqual(full.items.slice(0, 24))
  })

  it('projects a visible removal through mounted cards when the prefix already fills the viewport', () => {
    const mediaItems = Array.from({ length: 40 }, (_, index) => media(
      800,
      1_200 + ((index % 4) * 200),
    ))
    const options = { additionalHeight: 70, gap: 6, minColumnWidth: 320 }
    const settled = calculateMasonryLayout(mediaItems, 1_400, options)
    const skip = (index: number) => index === 4
    const stopped = projectMasonryLayout(
      mediaItems,
      1_400,
      options,
      settled,
      skip,
      { untilBottom: 800 },
    )
    const throughMounted = projectMasonryLayout(
      mediaItems,
      1_400,
      options,
      settled,
      skip,
      { throughIndex: 23, untilBottom: 800 },
    )
    const full = projectMasonryLayout(mediaItems, 1_400, options, settled, skip)

    expect(stopped.retainedIndices.at(-1)).toBeLessThan(23)
    expect(throughMounted.retainedIndices).toEqual(
      full.retainedIndices.filter((index) => index <= 23),
    )
    expect(
      throughMounted.retainedIndices.map((index) => throughMounted.items[index]),
    ).toEqual(
      full.retainedIndices
        .filter((index) => index <= 23)
        .map((index) => full.items[index]),
    )
  })
})
