import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MasonryFeed from '@/components/MasonryFeed.vue'
import MediaCard from '@/components/MediaCard.vue'
import type { VibeMasonryOptions } from '@/index'

function feedItem(postId: number) {
  return {
    postId,
    src: `https://example.com/${postId}.jpg`,
    preview: { src: `https://example.com/${postId}-preview.jpg`, width: 450, height: 600 },
    width: 900,
    height: 1200,
    items: [],
  }
}

function props(masonry?: VibeMasonryOptions) {
  const items = Array.from({ length: 12 }, (_, index) => feedItem(index + 1))
  return {
    canRetryEnd: false,
    enteringPostIds: new Set<number>(),
    entryDelays: new Map(),
    hasNext: false,
    infiniteScroll: true,
    isLoadingMore: false,
    items,
    loadMoreLocked: false,
    masonry,
    mediaIndices: new Map(),
    nextPageError: false,
    previewStates: new Map(items.map(item => [`${item.postId}:0`, 'ready' as const])),
    total: null,
  }
}

describe('MasonryFeed media during user scrolling', () => {
  let frames: FrameRequestCallback[] = []

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    frames = []
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => frames.push(callback)))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(450)
    vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('gallery-shell') ? 4000 : 500
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function wheelGesture(masonry?: VibeMasonryOptions) {
    const wrapper = mount(MasonryFeed, { props: props(masonry) })
    const gallery = wrapper.get<HTMLElement>('.gallery-shell')
    await wrapper.vm.$nextTick()
    frames.splice(0).forEach(frame => frame(16))
    await wrapper.vm.$nextTick()
    wrapper.emitted('visible')?.splice(0)
    await gallery.trigger('wheel', { deltaY: 400 })
    gallery.element.scrollTop = 400
    await gallery.trigger('scroll')
    frames.splice(0).forEach(frame => frame(32))
    await wrapper.vm.$nextTick()
    const visibleCards = wrapper.findAllComponents(MediaCard)
      .filter(card => card.props('fetchPriority') === 'high')
    return { wrapper, visibleCards }
  }

  it('pauses videos and defers loading by default', async () => {
    const { wrapper, visibleCards } = await wheelGesture()
    expect(visibleCards.length).toBeGreaterThan(0)
    expect(visibleCards.every(card => card.props('inViewport') === false)).toBe(true)
    expect(visibleCards.every(card => card.props('deferMedia') && card.props('mediaLoadingDeferred'))).toBe(true)
    expect(wrapper.emitted('visible') ?? []).toEqual([])
    expect(wrapper.emitted('scrollChange')).toEqual([[true]])
    wrapper.unmount()
  })

  it('keeps visible videos playing when pausing is turned off', async () => {
    const { wrapper, visibleCards } = await wheelGesture({ duringScroll: { pauseVideos: false } })
    expect(visibleCards.every(card => card.props('inViewport') === true)).toBe(true)
    expect(visibleCards.every(card => card.props('deferMedia') && card.props('mediaLoadingDeferred'))).toBe(true)
    expect(wrapper.emitted('visible') ?? []).toEqual([])
    wrapper.unmount()
  })

  it('loads media and reports visibility during the gesture when deferral is turned off', async () => {
    const { wrapper, visibleCards } = await wheelGesture({ duringScroll: { pauseVideos: false, deferMediaLoading: false } })
    expect(visibleCards.every(card => card.props('inViewport') === true)).toBe(true)
    expect(visibleCards.some(card => card.props('deferMedia') || card.props('mediaLoadingDeferred'))).toBe(false)
    expect(wrapper.emitted('visible')?.length).toBeGreaterThan(0)
    // Hosts still learn about the gesture for their own scheduling.
    expect(wrapper.emitted('scrollChange')).toEqual([[true]])
    wrapper.unmount()
  })

  async function autoScrollFeed(masonry?: VibeMasonryOptions, enabled = true) {
    const state = { layout: 'masonry', autoScroll: { enabled, paused: false } } as never
    const wrapper = mount(MasonryFeed, { props: { ...props(masonry), state } })
    await wrapper.vm.$nextTick()
    frames.splice(0).forEach(frame => frame(16))
    await wrapper.vm.$nextTick()
    const visibleCards = wrapper.findAllComponents(MediaCard)
      .filter(card => card.props('fetchPriority') === 'high')
    return { wrapper, visibleCards }
  }

  it('plays only fully visible videos while auto-scroll runs', async () => {
    const { wrapper, visibleCards } = await autoScrollFeed()
    const playing = visibleCards.filter(card => card.props('inViewport') === true)
    // Two 320 px rows meet a 450 px viewport: the first row fits, the second is cut off.
    expect(playing.length).toBeGreaterThan(0)
    expect(playing.length).toBeLessThan(visibleCards.length)
    // Partly visible cards still load; only playback waits.
    expect(visibleCards.some(card => card.props('deferMedia'))).toBe(false)
    wrapper.unmount()
  })

  it('plays every visible video during auto-scroll when hosts turn the limit off', async () => {
    const { wrapper, visibleCards } = await autoScrollFeed({ duringAutoScroll: { fullyVisibleVideosOnly: false } })
    expect(visibleCards.length).toBeGreaterThan(2)
    expect(visibleCards.every(card => card.props('inViewport') === true)).toBe(true)
    wrapper.unmount()
  })

  it('plays every visible video when auto-scroll is off', async () => {
    const { wrapper, visibleCards } = await autoScrollFeed(undefined, false)
    expect(visibleCards.every(card => card.props('inViewport') === true)).toBe(true)
    wrapper.unmount()
  })
})
