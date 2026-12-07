import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createVibe, type VibeInstance, type VibeItem, type VibePage } from '@/index'

function item(postId: number): VibeItem {
  return {
    postId,
    src: `https://example.com/${postId}.jpg`,
    preview: { src: `https://example.com/${postId}-preview.jpg`, width: 450, height: 600 },
    width: 900,
    height: 1200,
    items: [],
  }
}

describe('frontend autofill page append', () => {
  let instance: VibeInstance | null = null
  let pending: { cursor: unknown, reject: (error: Error) => void, resolve: (page: VibePage) => void }[]
  let target: HTMLDivElement
  const loadPage = vi.fn()
  const autofill = { strategy: 'frontend' as const, pageSize: 3, delayStepMs: 0 }

  beforeEach(() => {
    pending = []
    loadPage.mockReset().mockImplementation(({ cursor }) => new Promise((resolve, reject) => {
      pending.push({ cursor, reject, resolve })
    }))
    target = document.createElement('div')
    document.body.append(target)
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
  })

  afterEach(() => {
    instance?.destroy()
    instance = null
    target.remove()
    vi.restoreAllMocks()
  })

  function ids(): unknown[] {
    return instance!.getState().items.map(({ postId }) => postId)
  }

  async function respond(postIds: number[], next: string | null): Promise<void> {
    pending.at(-1)!.resolve({ items: postIds.map(item), next })
    await flushPromises()
  }

  it('shows each page of an initial load while later requests are pending', async () => {
    instance = createVibe({ autofill, loadPage, target })
    const mounting = instance.mount()
    await flushPromises()
    expect(instance.getState().isLoading).toBe(true)

    await respond([1], 'two')
    expect(pending.map(({ cursor }) => cursor)).toEqual([null, 'two'])
    expect(target.querySelector('[data-post-id="1"]')).not.toBeNull()
    expect(instance.getState()).toMatchObject({
      autofill: { missing: 2, received: 1, requests: 1, status: 'filling' },
      current: null,
      isLoading: false,
      isLoadingMore: true,
      next: 'two',
    })

    await respond([1, 2], 'three')
    expect(ids()).toEqual([1, 2])
    expect(instance.getState()).toMatchObject({ current: 'two', next: 'three' })

    await respond([3], 'four')
    await mounting
    expect(ids()).toEqual([1, 2, 3])
    expect(instance.getState()).toMatchObject({
      autofill: { missing: 0, received: 3, requests: 3, status: 'complete' },
      isLoadingMore: false,
    })
  })

  it('appends each page when loading more', async () => {
    instance = createVibe({
      autofill,
      infiniteScroll: false,
      initialPage: { items: [1, 2, 3].map(item), next: 'two' },
      loadPage,
      target,
    })
    await instance.mount()
    const loading = instance.loadNext()
    await flushPromises()

    await respond([4], 'three')
    expect(ids()).toEqual([1, 2, 3, 4])
    expect(instance.getState().isLoadingMore).toBe(true)

    await respond([5, 6], null)
    await loading
    expect(ids()).toEqual([1, 2, 3, 4, 5, 6])
  })

  it.each([
    ['a preloaded page', { items: [item(1)], next: 'two' }],
    ['an initial load', undefined],
  ])('keeps a card removed mid-fill out of later pages after %s', async (_label, initialPage) => {
    instance = createVibe({ autofill, infiniteScroll: false, initialPage, loadPage, target })
    const mounting = instance.mount()
    await flushPromises()
    if (!initialPage) await respond([1], 'two')

    await instance.removeItems([1])
    await respond([1, 2], 'three')
    expect(ids()).toEqual([2])

    await respond([3, 4], null)
    await mounting
    expect(ids()).toEqual([2, 3, 4])
  })

  it.each([
    ['still at the bottom', 1_000, [null, 'two', 'three']],
    ['away from the bottom', 5_000, [null, 'two']],
  ])('handles a bottom scroll made during autofill when the viewer is %s', async (
    _label, finalHeight, cursors,
  ) => {
    instance = createVibe({ autofill, loadPage, target })
    const mounting = instance.mount()
    await flushPromises()
    await respond([1], 'two')

    const gallery = target.querySelector<HTMLElement>('.masonry-feed')!
    let scrollHeight = 1_000
    Object.defineProperty(gallery, 'scrollHeight', { configurable: true, get: () => scrollHeight })
    gallery.scrollTop = 500
    vi.useFakeTimers()
    gallery.dispatchEvent(new Event('scroll'))
    await vi.advanceTimersByTimeAsync(1_000)
    vi.useRealTimers()
    expect(pending).toHaveLength(2)

    scrollHeight = finalHeight
    await respond([2, 3], 'three')
    await mounting
    await flushPromises()
    expect(pending.map(({ cursor }) => cursor)).toEqual(cursors)
  })
})
