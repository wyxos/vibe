import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MasonryFeed from '@/components/MasonryFeed.vue'
import MediaCard from '@/components/MediaCard.vue'

function feedItem(postId: number) {
  const preview = { src: `https://example.com/${postId}-preview.jpg`, width: 450, height: 600 }
  return { postId, src: `https://example.com/${postId}.jpg`, preview, width: 900, height: 1200, items: [] }
}

function props(items: ReturnType<typeof feedItem>[]) {
  return {
    canRetryEnd: false,
    enteringPostIds: new Set<number>(),
    entryDelays: new Map<number, number>(),
    hasNext: false,
    infiniteScroll: true,
    isLoadingMore: false,
    items,
    loadMoreLocked: false,
    masonry: { overscan: { minimumPx: 3000 } },
    mediaIndices: new Map(),
    nextPageError: false,
    previewStates: new Map(),
    total: null,
  }
}

describe('MasonryFeed mount batches', () => {
  let frames: FrameRequestCallback[] = []

  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => frames.push(callback)))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('mounts appended off-screen cards a few per frame', async () => {
    const items = Array.from({ length: 100 }, (_, index) => feedItem(index + 1))
    const reference = mount(MasonryFeed, { props: props(items) })
    await reference.vm.$nextTick()
    await reference.vm.$nextTick()
    const fullCount = reference.findAllComponents(MediaCard).length
    const viewportCount = reference.findAllComponents(MediaCard)
      .filter((card) => card.props('inViewport')).length
    reference.unmount()

    const wrapper = mount(MasonryFeed, { props: props(items.slice(0, 1)) })
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()
    frames = []
    await wrapper.setProps({ items })
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    const firstFrameCount = wrapper.findAllComponents(MediaCard).length
    expect(firstFrameCount).toBeLessThan(fullCount)
    expect(firstFrameCount).toBeLessThanOrEqual(viewportCount + 4)

    for (let frame = 0; frame < 50 && frames.length > 0; frame += 1) {
      frames.splice(0).forEach((callback) => callback(16))
      await wrapper.vm.$nextTick()
    }
    expect(wrapper.findAllComponents(MediaCard)).toHaveLength(fullCount)
  })
})
