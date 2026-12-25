import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import MediaCard from '@/components/MediaCard.vue'
import { createCardPosition } from '@/components/cardPosition'

function props(extension: 'jpg' | 'mp4') {
  return {
    active: false,
    entering: false,
    fetchPriority: 'low' as 'high' | 'low',
    inViewport: false,
    position: createCardPosition(0, 1),
    item: {
      postId: 15,
      src: `https://example.com/15.${extension}`,
      preview: { src: `https://example.com/15-preview.${extension}`, width: 450, height: 600 },
      width: 900,
      height: 1200,
      items: [],
    },
    layout: 'masonry' as const,
    mediaIndex: 0,
    mediaLoadingDeferred: false,
    previewState: 'loading' as 'loading' | 'ready',
    total: null,
  }
}

describe('media load timeout', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false)
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined)
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each([
    ['mp4', 'loading'], ['jpg', 'loading'], ['mp4', 'ready'],
  ] as const)('counts from the moment a waiting %s card is asked to load (%s)', async (extension, previewState) => {
    const wrapper = mount(MediaCard, { props: { ...props(extension), previewState } })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(wrapper.emitted('error')).toBeUndefined()

    await wrapper.setProps({ fetchPriority: 'high', inViewport: true })
    await vi.advanceTimersByTimeAsync(29_000)
    expect(wrapper.find('[data-test="media-retry"]').exists()).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(wrapper.emitted('error')).toEqual([[0]])
    expect(wrapper.find('[data-test="media-retry"]').exists()).toBe(true)
  })

  it('stops counting when a card leaves the viewport before it loads', async () => {
    const wrapper = mount(MediaCard, {
      props: { ...props('mp4'), fetchPriority: 'high', inViewport: true },
    })
    await vi.advanceTimersByTimeAsync(10_000)
    await wrapper.setProps({ fetchPriority: 'low', inViewport: false })
    await vi.advanceTimersByTimeAsync(120_000)
    expect(wrapper.emitted('error')).toBeUndefined()
  })

  it('still reports a file that fails while waiting', async () => {
    const wrapper = mount(MediaCard, { props: props('mp4') })
    await wrapper.get('video').trigger('error')
    expect(wrapper.emitted('mediaError')).toHaveLength(1)
    expect(wrapper.find('[data-test="media-retry"]').exists()).toBe(true)
  })
})
