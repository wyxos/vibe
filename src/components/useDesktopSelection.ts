import type { VibeItem, VibeItemId } from '../types'
import { cardControlSelector } from './cardChromeSelection'
import { useSelectionContext } from './useSelectionContext'

function modifiedCard(event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.altKey
    || !(event.ctrlKey || event.metaKey || event.shiftKey) || !(event.target instanceof Element)) return
  const card = event.target.closest<HTMLElement>('.masonry-item[data-feed-index]:not([inert])')
  if (!card || card.closest('.masonry-feed') !== event.currentTarget) return
  const control = event.target.closest(cardControlSelector)
  if (control && control !== card && card.contains(control)
    && !control.matches('.media-card-activator, .vibe-selection-check, .vibe-selection-check input, video.media-preview:not([controls])')) return
  return card
}

export function useDesktopSelection(items: () => readonly VibeItem[]) {
  const controller = useSelectionContext()?.controller
  const enabled = controller?.enabled && controller.selectionOptions.desktopSelection
  let range: { anchor: VibeItemId; snapshot: readonly VibeItemId[] } | undefined

  function onCardMouseDown(event: MouseEvent) {
    // Prevent the browser extending a text selection across the intervening cards.
    if (enabled && event.shiftKey && modifiedCard(event)) event.preventDefault()
  }

  function onCardClick(event: MouseEvent) {
    if (!enabled || !controller) return
    const card = modifiedCard(event)
    if (!card) return
    const loaded = items()
    const index = Number(card.dataset.feedIndex)
    const item = loaded[index]
    if (!item || String(item.postId) !== card.dataset.postId) return
    event.stopPropagation()
    const input = event.target instanceof HTMLInputElement ? event.target : null
    if (!input) event.preventDefault()
    if (controller.state.busy) return
    if (event.shiftKey) {
      // Keep the anchor fixed across repeated Shift clicks. Ordinary toggles,
      // clear, box selection and API writes all replace the frozen snapshot.
      const selected = controller.state.selectedIds
      const anchor = range?.snapshot === selected ? range.anchor : selected.at(-1)
      const start = anchor === undefined ? -1 : loaded.findIndex(candidate => String(candidate.postId) === String(anchor))
      const ids = start < 0 ? [item.postId] : loaded.slice(Math.min(start, index), Math.max(start, index) + 1)
        .map(candidate => candidate.postId)
      controller.set(event.ctrlKey || event.metaKey ? [...selected, ...ids] : ids)
      range = { anchor: start < 0 ? item.postId : loaded[start]!.postId, snapshot: controller.state.selectedIds }
    } else {
      controller.toggle(item.postId)
    }
    // A native checkbox toggles before click dispatch, even for a range
    // whose endpoint was already checked.
    if (input) input.checked = controller.isSelected(item.postId)
  }

  return { onCardClick, onCardMouseDown }
}
