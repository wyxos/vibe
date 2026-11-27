import { onBeforeUnmount, shallowRef, type Ref } from 'vue'
import { indexSnapshotsMatch } from '../core/masonryViewportIndex'

// Cards outside the viewport mount a few per frame, so a new page doesn't freeze scrolling.
const OFFSCREEN_CARDS_PER_FRAME = 4

export function useMasonryMountBatches(
  overscanIndices: Ref<readonly number[]>,
  viewportIndices: () => ReadonlySet<number>,
) {
  const mountedIndices = shallowRef<readonly number[]>([])
  let frame: number | null = null

  function sync(): void {
    const mounted = new Set(mountedIndices.value)
    const viewport = viewportIndices()
    // The first render and visible cards mount at once; only extra off-screen cards wait.
    let budget = mounted.size === 0 ? Number.POSITIVE_INFINITY : OFFSCREEN_CARDS_PER_FRAME
    let deferred = false
    const next = overscanIndices.value.filter((index) => {
      if (mounted.has(index) || viewport.has(index)) return true
      if (budget <= 0) { deferred = true; return false }
      budget -= 1
      return true
    })
    if (!indexSnapshotsMatch(mountedIndices.value, next)) mountedIndices.value = next
    if (!deferred || frame !== null) return
    frame = requestAnimationFrame(() => {
      frame = null
      sync()
    })
  }

  onBeforeUnmount(() => {
    if (frame !== null) cancelAnimationFrame(frame)
  })

  return { mountedIndices, sync }
}
