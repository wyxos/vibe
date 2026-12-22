import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive, shallowRef } from 'vue'

import { createVibe, type VibeExternalPlayback, type VibeInstance, type VibeItem, type VibeMediaOverlayProps } from '@/index'
import MediaCard from '@/components/MediaCard.vue'
import { createCardPosition } from '@/components/cardPosition'

function cover(postId: number): VibeItem {
  return { postId, src: `https://example.com/${postId}.jpg`, type: 'image', width: 640, height: 640, items: [] }
}

function player(patch: Partial<VibeExternalPlayback> = {}) {
  return reactive({
    currentTime: 12, duration: 90, playing: false, loading: false, ended: false,
    seek: vi.fn(), togglePlayback: vi.fn(), ...patch,
  })
}

describe('external playback', () => {
  let instance: VibeInstance | null = null
  let target: HTMLElement

  afterEach(() => {
    instance?.destroy()
    instance = null
    target?.remove()
    vi.useRealTimers()
  })

  async function reel(
    playback: (media: VibeMediaOverlayProps) => VibeExternalPlayback | undefined,
    options: Partial<Parameters<typeof createVibe>[0]> = {},
  ) {
    target = document.createElement('div')
    document.body.append(target)
    instance = createVibe({
      target, layout: 'reel', initialPage: { items: [cover(1), cover(2)], next: null },
      mediaCard: { controls: { playback } }, ...options,
    })
    await instance.mount()
    await nextTick()
    for (const image of target.querySelectorAll('img.media-preview')) image.dispatchEvent(new Event('load'))
    await nextTick()
    await nextTick()
  }
  const find = <T extends HTMLElement>(selector: string) => target.querySelector<T>(`.media-controls ${selector}`)

  it('drives the shared audio controls on the active image and follows the player', async () => {
    const state = player()
    await reel(({ item }) => item.postId === 1 ? state : undefined)

    expect(target.querySelector('audio, video')).toBeNull()
    expect(target.querySelector('.media-controls')!.getAttribute('aria-label')).toBe('Audio controls')
    expect(find('.media-control-time')!.textContent).toContain('0:12 / 1:30')
    find('.media-control-playback')!.click()
    expect(state.togglePlayback).toHaveBeenCalledOnce()

    const seek = find<HTMLInputElement>('.media-control-seek')!
    seek.value = '45'
    seek.dispatchEvent(new Event('input'))
    expect(state.seek).toHaveBeenCalledWith(45)

    Object.assign(state, { currentTime: 46, playing: true })
    await nextTick()
    expect(find('.media-control-playback')!.getAttribute('aria-label')).toBe('Pause audio')
    expect(find('.media-control-time')!.textContent).toContain('0:46 / 1:30')

    find('.media-control-options-toggle')!.click()
    await nextTick()
    expect(find('.media-control-rate')).toBeNull()
  })

  it('shows progress on the play button and ignores presses until playback starts', async () => {
    const state = player({ loading: true })
    await reel(() => state)
    const play = find<HTMLButtonElement>('.media-control-playback')!
    expect(play.disabled).toBe(true)
    expect(play.getAttribute('aria-busy')).toBe('true')
    target.querySelector<HTMLElement>('.reel-item img')!.click()
    expect(state.togglePlayback).not.toHaveBeenCalled()
    state.loading = false
    await nextTick()
    target.querySelector<HTMLElement>('.reel-item img')!.click()
    expect(state.togglePlayback).toHaveBeenCalledOnce()
  })

  it('keeps volume and mute in the shared reel audio state', async () => {
    const onReelAudioStateChange = vi.fn()
    await reel(() => player(), {
      initialReelAudioState: { lastAudibleVolume: 0.6, muted: false, volume: 0.6 }, onReelAudioStateChange,
    })
    const volume = find<HTMLInputElement>('.media-control-volume')!
    expect(volume.value).toBe('0.6')
    volume.value = '0.3'
    volume.dispatchEvent(new Event('input'))
    expect(onReelAudioStateChange).toHaveBeenLastCalledWith({ lastAudibleVolume: 0.3, muted: false, volume: 0.3 })
    find('.media-control-mute')!.click()
    expect(onReelAudioStateChange).toHaveBeenLastCalledWith({ lastAudibleVolume: 0.3, muted: true, volume: 0.3 })
    await nextTick()
    expect(find('.media-control-mute')!.getAttribute('aria-label')).toBe('Unmute audio')
  })

  it('auto-advances at the end of external playback, not after the image interval', async () => {
    const state = player({ playing: true })
    const onStateChange = vi.fn()
    await reel(({ item }) => item.postId === 1 ? state : undefined, {
      onStateChange, reelAutoAdvance: { enabled: true, intervalMs: 1_000 },
    })
    const active = () => target.querySelector<HTMLElement>('.reel-feed')!.dataset.activePostId
    expect(target.querySelector('[role="progressbar"], .reel-auto-advance')).toBeNull()
    expect(active()).toBe('1')
    Object.assign(state, { playing: false, ended: true })
    await nextTick()
    await nextTick()
    expect(active()).toBe('2')
  })

  it('leaves images without a player and inactive cards alone', async () => {
    const enabled = shallowRef(false)
    const playback = vi.fn(() => enabled.value ? player() : undefined)
    const wrapper = mount(MediaCard, { props: {
      active: false, entering: false, fetchPriority: 'low', position: createCardPosition(0, 1), item: cover(1),
      layout: 'reel', mediaIndex: 0, previewState: 'ready', total: null, mediaCard: { controls: { playback } },
    } })
    expect(playback).not.toHaveBeenCalled()
    wrapper.unmount()
    await reel(playback)
    expect(find('.media-control-seek')).toBeNull()
    enabled.value = true
    await nextTick()
    expect(find('.media-control-seek')).not.toBeNull()
  })
})
