import { watch, type Ref } from 'vue'
import type { VibeItemId } from '../types'
import type { MasonryFeedProps } from '../core/feed'
import type { MasonryLayout } from '../core/masonry'
import { useDesktopSelection } from './useDesktopSelection'
import { useSelectionBox } from './useSelectionBox'
import { useSelectionContext } from './useSelectionContext'

export function useMasonrySelection(
  props: MasonryFeedProps & { leavingPostIds: ReadonlySet<VibeItemId> },
  visibleIndices: Ref<readonly number[]>, grid: Ref<HTMLElement | null>, layout: Ref<MasonryLayout>,
) {
  const context = useSelectionContext()
  const { onCardClick, onCardMouseDown } = useDesktopSelection(() => props.items)
  const { startBox, boxStyle, preview, consumeClick } = useSelectionBox(
    grid, () => layout.value.items, () => props.suspended, () => props.leavingPostIds,
  )
  if (context) watch(() => visibleIndices.value.map(index => props.items[index]?.postId)
    .filter((id): id is VibeItemId => id !== undefined), ids => { context.visibleIds.value = ids }, { immediate: true })
  function onClick(event: MouseEvent) {
    if (consumeClick(event)) return
    const controller = context?.controller
    if (!controller?.enabled || !controller.selectionOptions.clearOnBackgroundClick || !controller.state.count
      || event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const target = event.target
    if (!(target instanceof HTMLElement) || !target.matches('.masonry, .masonry-feed, .masonry-bottom-space')) return
    const feed = event.currentTarget
    if (!(feed instanceof HTMLElement)) return
    const bounds = feed.getBoundingClientRect()
    // Native scrollbar gutters belong to scrolling, even when the feed is the event target.
    if (event.clientX < bounds.left + feed.clientLeft || event.clientX >= bounds.left + feed.clientLeft + feed.clientWidth
      || event.clientY < bounds.top + feed.clientTop || event.clientY >= bounds.top + feed.clientTop + feed.clientHeight) return
    controller.clear()
  }
  const events = context?.controller.selectionOptions.desktopSelection
    ? { onClick, onClickCapture: onCardClick, onMousedownCapture: onCardMouseDown, onPointerdown: startBox }
    : { onClick }
  return { boxStyle, preview, events }
}
