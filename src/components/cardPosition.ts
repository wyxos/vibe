import { camelize, shallowReactive, toRaw, watch, type Component, type CSSProperties, type Ref } from 'vue'
import type { VibeCardRegionProps } from '../types'

/**
 * Where a card sits in the feed. Feeds keep one object per item and update it
 * in place, so a move or renumbering reaches only the parts that show it: the
 * card's own style and the card regions. The rest of the card does not render.
 */
export interface CardPosition {
  index: number
  loadedCount: number
  style: CSSProperties | undefined
}

export function createCardPosition(index = 0, loadedCount = 0, style?: CSSProperties): CardPosition {
  return shallowReactive({ index, loadedCount, style })
}

/** One position per item object. Feeds call this while rendering; it only writes changed fields. */
export function createCardPositions() {
  const positions = new WeakMap<object, CardPosition>()
  return (item: object, index: number, loadedCount: number, style?: CSSProperties): CardPosition => {
    const position = positions.get(item)
    if (!position) {
      const created = createCardPosition(index, loadedCount, style)
      positions.set(item, created)
      return created
    }
    // Read the raw object so the rendering feed does not depend on its own writes.
    const current = toRaw(position)
    if (current.index !== index) position.index = index
    if (current.loadedCount !== loadedCount) position.loadedCount = loadedCount
    if (!sameStyle(current.style, style)) position.style = style
    return position
  }
}

function sameStyle(a: CSSProperties | undefined, b: CSSProperties | undefined): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const keys = Object.keys(a) as (keyof CSSProperties)[]
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key])
}

function hyphenate(key: string): string {
  return key.startsWith('--') ? key : key.replace(/\B([A-Z])/g, '-$1').toLowerCase()
}

function applyStyle(element: HTMLElement, next: CSSProperties | undefined, previous: CSSProperties | undefined): void {
  const style = element.style
  for (const key of Object.keys(previous ?? {})) {
    if (!next || !(key in next)) style.removeProperty(hyphenate(key))
  }
  for (const [key, value] of Object.entries(next ?? {})) {
    if (previous?.[key as keyof CSSProperties] !== value) style.setProperty(hyphenate(key), value == null ? '' : String(value))
  }
}

/**
 * Keep the card element's style and feed index in step with its position
 * without re-rendering the card. The template renders the current values once;
 * later changes are written to the element directly.
 */
export function useCardPositionBinding(
  element: Ref<HTMLElement | null>,
  position: () => CardPosition,
  indexed: () => boolean,
) {
  let applied: CSSProperties | undefined
  watch(() => position().style, (next) => {
    if (!element.value) return
    applyStyle(element.value, next, applied)
    applied = next
  }, { flush: 'sync' })
  watch(() => indexed() && position().index, (index) => {
    if (!element.value) return
    if (index === false) delete element.value.dataset.feedIndex
    else element.value.dataset.feedIndex = String(index)
  }, { flush: 'sync' })
  return {
    style: () => (applied = toRaw(position()).style),
    feedIndex: () => (indexed() ? toRaw(position()).index : undefined),
  }
}

/**
 * Region components receive only the card-region props they declare, so a
 * renumbered card does not re-render a region that does not show its number.
 * Components that declare no props receive every prop.
 */
export function declaredRegionProps(component: Component): ReadonlySet<keyof VibeCardRegionProps> | null {
  const props = (component as { props?: unknown }).props
  const names = Array.isArray(props)
    ? props.map(String)
    : props && typeof props === 'object' ? Object.keys(props) : null
  return names ? new Set(names.map(name => camelize(name) as keyof VibeCardRegionProps)) : null
}
