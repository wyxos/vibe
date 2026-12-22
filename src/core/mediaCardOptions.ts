import type { Component } from 'vue'

import type { VibeMediaError } from './mediaPreview'
import type { VibeMediaOverlayProps, VibeReelAutoAdvanceOptions, VibeReelAutoAdvanceState } from '../types'

export interface VibeMediaControlAction {
  id: string
  label: string
  disabled?: boolean
  selected?: boolean
  /** Keep the options open for inline selection. Defaults to false. */
  keepOpen?: boolean
  onSelect: () => void
}

/** A player the consumer runs for media Vibe cannot load itself, such as a protected stream. */
export interface VibeExternalPlayback {
  /** Seconds. */
  currentTime: number
  /** Seconds. Seeking stays disabled while this is 0. */
  duration: number
  playing: boolean
  /** Playback was requested and has not started yet. */
  loading?: boolean
  /** Playback reached the end. Auto-advance continues when this becomes true. */
  ended?: boolean
  seek: (time: number) => void
  togglePlayback: () => void
}

export interface VibeMediaControlsOptions {
  /**
   * Show audio controls on the active reel image, such as a track's cover, and drive the returned player.
   * Return reactive values. Volume and mute use the shared reel audio state.
   */
  playback?: (media: VibeMediaOverlayProps) => VibeExternalPlayback | undefined
  /** Replace the phone drawer content. Vibe retains the modal and dismissal lifecycle. */
  drawer?: { component: Component; class?: string }
  showMute?: boolean
  /** Defaults to Vibe's standard speeds. An empty array hides speed controls. */
  playbackRates?: readonly number[]
  /** Resolve actions for the active media. Selection and playback changes belong to the consumer. */
  actions?: (media: VibeMediaOverlayProps) => readonly VibeMediaControlAction[]
}

export interface VibeMediaControlsDrawerProps {
  media: VibeMediaOverlayProps
  actions: readonly VibeMediaControlAction[]
  close: () => void
  selectAction: (action: VibeMediaControlAction) => void
  muted: boolean
  toggleMute: () => void
  playbackRate: number
  playbackRates: readonly number[]
  setPlaybackRate: (rate: number) => void
  reelPlayback?: {
    fullscreen: boolean
    canFullscreen: boolean
    toggleFullscreen: () => void
    autoAdvance: Readonly<VibeReelAutoAdvanceState>
    setAutoAdvance: (update: VibeReelAutoAdvanceOptions) => void
  }
}

export interface VibeCardChromeStyle {
  background?: 'default' | 'transparent'
  paddingX?: number
  paddingY?: number
}

export interface VibeMediaCardOptions {
  controls?: VibeMediaControlsOptions
  error?: VibeMediaError
  feedPreload?: 'none' | 'visible-post'
  footer?: VibeCardChromeStyle
  header?: VibeCardChromeStyle
  overlay?: {
    component: Component
  }
  /** Mute masonry previews (default true). Reel audio uses initialReelAudioState. */
  videoMuted?: boolean
  /** Keep masonry video playback paused until its card transition settles. */
  pauseVideoDuringTransitions?: boolean
}

export interface VibeReelAudioState {
  lastAudibleVolume: number
  muted: boolean
  volume: number
}
