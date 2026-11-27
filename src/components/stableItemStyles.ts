import type { CSSProperties } from 'vue'

// Returns the previous style object when nothing changed, so Vue skips
// re-rendering cards whose position did not move.
export function createStableItemStyles() {
  const cache = new WeakMap<object, CSSProperties>()
  return (owner: object | undefined, style: CSSProperties): CSSProperties => {
    if (!owner) return style
    const previous = cache.get(owner)
    if (previous && sameStyle(previous, style)) return previous
    cache.set(owner, style)
    return style
  }
}

function sameStyle(a: CSSProperties, b: CSSProperties): boolean {
  const keys = Object.keys(a) as (keyof CSSProperties)[]
  if (keys.length !== Object.keys(b).length) return false
  return keys.every(key => a[key] === b[key])
}
