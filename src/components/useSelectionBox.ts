import { computed, onScopeDispose, shallowRef, watch, type Ref } from 'vue'
import type { MasonryPosition } from '../core/masonry'
import type { VibeItemId } from '../types'
import { useSelectionContext } from './useSelectionContext'

export function useSelectionBox(
  grid: Ref<HTMLElement | null>,
  positions: () => readonly MasonryPosition[],
  suspended: () => boolean | undefined,
  leaving: () => ReadonlySet<VibeItemId>,
) {
  const controller = useSelectionContext()?.controller
  const box = shallowRef<MasonryPosition | null>(null)
  const boxStyle = shallowRef<Record<string, string> | null>(null)
  const enabled = computed(() => controller?.enabled && controller.selectionOptions.desktopSelection
    && !controller.state.busy && controller.state.mode !== 'arrange' && !suspended())
  let cancel: (() => void) | undefined
  let suppressClick = false

  onScopeDispose(() => cancel?.())
  watch(enabled, active => { if (!active) cancel?.() })

  function preview(index: number) {
    const area = box.value
    if (!area) return false
    const card = positions()[index]
    return !!card && card.width > 0 && card.height > 0
      && card.x < area.x + area.width && card.x + card.width > area.x
      && card.y < area.y + area.height && card.y + card.height > area.y
      && !leaving().has(controller!.getItems()[index]!.postId)
  }

  function consumeClick(event: MouseEvent) {
    if (!suppressClick || !event.detail) return false
    suppressClick = false
    event.stopPropagation()
    return true
  }

  function startBox(event: PointerEvent) {
    if (cancel || !event.isPrimary) return
    suppressClick = false
    const feed = event.currentTarget
    const content = grid.value
    if (!enabled.value || !content || !(feed instanceof HTMLElement) || event.defaultPrevented
      || event.button !== 0 || event.pointerType !== 'mouse' || event.altKey
      || !(event.target instanceof HTMLElement)
      || !event.target.matches('.masonry, .masonry-feed, .masonry-bottom-space')) return
    const bounds = feed.getBoundingClientRect()
    const left = bounds.left + feed.clientLeft
    const top = bounds.top + feed.clientTop
    if (event.clientX < left || event.clientX >= left + feed.clientWidth
      || event.clientY < top || event.clientY >= top + feed.clientHeight) return

    const origin = content.getBoundingClientRect()
    const x = event.clientX - origin.left
    const y = event.clientY - origin.top
    const id = event.pointerId
    const listeners = new AbortController()
    const options = { signal: listeners.signal }
    let pointer = event
    event.preventDefault()
    feed.setPointerCapture(id)

    function update() {
      if (!box.value && Math.hypot(pointer.clientX - event.clientX, pointer.clientY - event.clientY) < 4) return
      const rect = content!.getBoundingClientRect()
      const endX = Math.max(left, Math.min(bounds.right, pointer.clientX))
      const endY = Math.max(top, Math.min(bounds.bottom, pointer.clientY))
      const startX = rect.left + x
      const startY = rect.top + y
      const minX = Math.min(startX, endX)
      const minY = Math.min(startY, endY)
      const width = Math.max(1, Math.abs(startX - endX))
      const height = Math.max(1, Math.abs(startY - endY))
      box.value = { x: minX - rect.left, y: minY - rect.top, width, height }
      boxStyle.value = { left: minX - left + 'px', top: minY - top + 'px', width: width + 'px', height: height + 'px' }
    }

    const finish = () => {
      listeners.abort()
      if (feed.hasPointerCapture(id)) feed.releasePointerCapture(id)
      suppressClick = true
      box.value = boxStyle.value = null
      cancel = undefined
    }
    cancel = finish
    feed.addEventListener('pointermove', move => {
      if (move.pointerId !== id) return
      pointer = move
      update()
    }, options)
    feed.addEventListener('scroll', update, options)
    feed.addEventListener('pointerup', up => {
      if (up.pointerId !== id) return
      pointer = up
      update()
      const dragged = !!box.value
      if (dragged && enabled.value && controller) {
        const ids = event.ctrlKey || event.metaKey || event.shiftKey ? [...controller.state.selectedIds] : []
        // Only release visits the full packed layout, including virtualized cards.
        const items = controller.getItems()
        positions().forEach((_, index) => { if (preview(index)) ids.push(items[index]!.postId) })
        controller.set(ids)
      }
      finish()
      suppressClick = dragged
    }, options)
    for (const type of ['pointercancel', 'lostpointercapture'] as const) {
      feed.addEventListener(type, e => { if (e.pointerId === id) finish() }, options)
    }
    window.addEventListener('blur', finish, options)
    window.addEventListener('keydown', key => {
      if (key.key !== 'Escape') return
      key.preventDefault()
      key.stopPropagation()
      finish()
    }, { ...options, capture: true })
  }

  return { startBox, boxStyle, preview, consumeClick }
}
