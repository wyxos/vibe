import {
  computed, onBeforeUnmount, shallowReactive, shallowRef, watch, type ComponentPublicInstance, type CSSProperties, type Ref,
} from 'vue'
import type { ReelControlsVisibility } from './useReelControlsVisibility'

interface ReelFullscreenChromeOptions {
  activity: ReelControlsVisibility
  fullscreen: Readonly<Ref<boolean>> | undefined
  gallery: () => HTMLElement | null
  /** Keeps the regions on screen while no media can bring them back. */
  pinned: () => boolean
}

/** In fullscreen the header and footer lie over the media and leave with the media controls. */
export function useReelFullscreenChrome({ activity, fullscreen, gallery, pinned }: ReelFullscreenChromeOptions) {
  const header = shallowRef<HTMLElement | null>(null)
  const footer = shallowRef<HTMLElement | null>(null)
  const heights = shallowReactive({ header: 0, footer: 0 })
  const active = computed(() => fullscreen?.value === true)
  const hidden = computed(() => active.value && activity.idle.value && !pinned())
  const focus = Symbol('chrome-focus')
  let observer: ResizeObserver | null = null

  function measure() {
    heights.header = header.value?.offsetHeight ?? 0
    heights.footer = footer.value?.offsetHeight ?? 0
  }

  watch([active, header, footer], ([isActive, ...regions]) => {
    observer?.disconnect()
    observer = null
    activity.release(focus)
    if (!isActive) return
    measure()
    if (typeof ResizeObserver === 'undefined') return
    observer = new ResizeObserver(measure)
    for (const region of regions) if (region) observer.observe(region)
  }, { flush: 'post' })
  watch(active, (isActive) => { if (isActive) activity.reveal() })
  watch(hidden, (isHidden) => {
    const focused = document.activeElement
    if (isHidden && (header.value?.contains(focused) || footer.value?.contains(focused))) {
      gallery()?.focus({ preventScroll: true })
    }
  })
  onBeforeUnmount(() => { observer?.disconnect(); activity.release(focus) })

  const region = computed(() => ({
    class: { 'media-card-region--idle-hidden': hidden.value },
    inert: hidden.value || undefined,
    'aria-hidden': hidden.value || undefined,
    onPointerdown: () => { if (active.value) activity.reveal() },
    onFocusin: (event: FocusEvent) => {
      // A pressed button keeps focus, but only keyboard focus needs the region to stay.
      if (active.value && (event.target as HTMLElement).matches(':focus-visible')) activity.hold(focus)
    },
    onFocusout: (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof Node) || !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) {
        activity.release(focus)
      }
    },
  }))
  const shellStyle = computed<CSSProperties | undefined>(() => active.value ? {
    '--vibe-reel-header-height': `${heights.header}px`,
    '--vibe-reel-footer-height': `${heights.footer}px`,
  } as CSSProperties : undefined)

  function attach(target: Ref<HTMLElement | null>) {
    return (instance: Element | ComponentPublicInstance | null) => {
      target.value = (instance && '$el' in instance ? instance.$el : instance) as HTMLElement | null
    }
  }
  function onPointermove(event: PointerEvent) {
    if (active.value && activity.pointerMoved(event)) activity.reveal()
  }

  return { attachHeader: attach(header), attachFooter: attach(footer), onPointermove, region, shellStyle }
}
