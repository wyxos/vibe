import { defineComponent, h, nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import CardRegion from '@/components/CardRegion.vue'
import MediaCard from '@/components/MediaCard.vue'
import { createCardPosition, createCardPositions } from '@/components/cardPosition'

const item = {
  postId: 1,
  src: 'https://example.test/1.jpg',
  preview: { src: 'https://example.test/1-preview.jpg', width: 10, height: 10 },
  width: 10,
  height: 10,
  items: [],
}

function countingRegion(props?: string[]) {
  const seen: Record<string, unknown>[] = []
  const component = defineComponent({
    props,
    inheritAttrs: false,
    setup: (declared, { attrs }) => () => {
      seen.push({ ...(props ? declared : attrs) })
      return h('span')
    },
  })
  return { component, seen }
}

describe('card positions', () => {
  it('moves and renumbers a card without rendering it again', async () => {
    const position = createCardPosition(0, 2, { transform: 'translate3d(0px, 0px, 0)', '--masonry-entry-delay': '0ms' })
    const wrapper = mount(MediaCard, {
      props: { entering: false, fetchPriority: 'high', item, layout: 'masonry', mediaIndex: 0, position, previewState: 'ready', total: 2 },
    })
    await flushPromises()
    const card = wrapper.element as HTMLElement
    const rendered = wrapper.vm.$.subTree
    expect(card.style.transform).toBe('translate3d(0px, 0px, 0)')
    expect(card.dataset.feedIndex).toBe('0')

    position.style = { transform: 'translate3d(0px, 40px, 0)' }
    position.index = 1
    await nextTick()

    expect(card.style.transform).toBe('translate3d(0px, 40px, 0)')
    expect(card.style.getPropertyValue('--masonry-entry-delay')).toBe('')
    expect(card.dataset.feedIndex).toBe('1')
    expect(wrapper.vm.$.subTree).toBe(rendered)
  })

  it('updates only the fields that changed and keeps one position per item', () => {
    const positionFor = createCardPositions()
    const first = positionFor(item, 0, 2, { width: '10px' })
    expect(positionFor(item, 0, 2, { width: '10px' })).toBe(first)
    const style = first.style
    positionFor(item, 1, 2, { width: '10px' })
    expect(first.index).toBe(1)
    expect(first.style).toBe(style)
    expect(positionFor({ ...item }, 1, 2)).not.toBe(first)
  })

  it('passes regions only the props they declare', async () => {
    const position = createCardPosition(3, 9)
    const numbered = countingRegion(['index', 'loadedCount'])
    const media = countingRegion(['mediaItem'])
    const open = countingRegion()
    const region = (component: unknown) => mount(CardRegion, {
      props: { item, layout: 'masonry', mediaIndex: 0, placement: 'footer', position, region: { component: component as never, height: 20 }, total: 9 },
    })
    region(numbered.component)
    region(media.component)
    region(open.component)

    expect(numbered.seen[0]).toEqual({ index: 3, loadedCount: 9 })
    expect(Object.keys(media.seen[0]!)).toEqual(['mediaItem'])
    expect(Object.keys(open.seen[0]!).sort()).toEqual(['index', 'item', 'layout', 'loadedCount', 'mediaCount', 'mediaIndex', 'mediaItem', 'mediaSource', 'total'])

    position.index = 2
    position.loadedCount = 8
    await nextTick()

    expect(numbered.seen.at(-1)).toEqual({ index: 2, loadedCount: 8 })
    expect(media.seen).toHaveLength(1)
    expect(open.seen.at(-1)).toMatchObject({ index: 2, loadedCount: 8 })
  })
})
