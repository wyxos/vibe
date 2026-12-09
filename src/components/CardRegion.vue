<script setup lang="ts">
import { computed } from 'vue'
import { useCardChromeSelection } from './cardChromeSelection'
import { declaredRegionProps, type CardPosition } from './cardPosition'

import {
  clampMediaIndex,
  mediaAssetAt,
  mediaAssets,
} from '../core/mediaAsset'
import type {
  VibeCardRegion,
  VibeCardRegionProps,
  VibeCardChromeStyle,
  VibeItem,
  VibeLayout,
  VibeMediaSource,
} from '../types'

const props = defineProps<{
  item: VibeItem
  layout: VibeLayout
  mediaIndex: number
  mediaSource?: VibeMediaSource
  placement: 'footer' | 'header'
  position: CardPosition
  region: VibeCardRegion
  deferMount?: boolean
  style?: VibeCardChromeStyle
  total: number | null
}>()
const selectChrome = useCardChromeSelection(() => props.item.postId, () => props.layout)

const normalizedMediaIndex = computed(() => (
  clampMediaIndex(props.item, props.mediaIndex)
))
const mediaItems = computed(() => mediaAssets(props.item))
const mediaItem = computed(() => (
  mediaAssetAt(props.item, normalizedMediaIndex.value)
))
const declared = computed(() => declaredRegionProps(props.region.component))
// Read each value only when the region declares it, so this region renders
// again only when something it shows changes.
const regionProps = computed(() => {
  const accepted = declared.value
  const values: Partial<VibeCardRegionProps> = {}
  const add = <K extends keyof VibeCardRegionProps>(name: K, value: () => VibeCardRegionProps[K]) => {
    if (!accepted || accepted.has(name)) values[name] = value()
  }
  add('index', () => props.position.index)
  add('item', () => props.item)
  add('layout', () => props.layout)
  add('loadedCount', () => props.position.loadedCount)
  add('mediaCount', () => mediaItems.value.length)
  add('mediaIndex', () => normalizedMediaIndex.value)
  add('mediaItem', () => mediaItem.value)
  add('mediaSource', () => props.mediaSource ?? 'preview')
  add('total', () => props.total)
  return values
})
const chromeStyle = computed(() => ({
  height: `${props.region.height}px`,
  paddingBlock: props.style?.paddingY === undefined
    ? undefined
    : `${props.style.paddingY}px`,
  paddingInline: props.style?.paddingX === undefined
    ? undefined
    : `${props.style.paddingX}px`,
}))
const background = computed(() => (
  props.style?.background ?? props.region.background
))
</script>

<template>
  <div
    class="media-card-region"
    :class="[
      `media-card-${placement}`,
      {
        'media-card-region--transparent': background === 'transparent',
      },
    ]"
    :style="chromeStyle"
    @click.capture="selectChrome"
    @click.stop
    @keydown.stop
  >
    <component
      v-if="!deferMount || !region.deferMountDuringScroll"
      :is="region.component"
      v-bind="regionProps"
    />
  </div>
</template>
