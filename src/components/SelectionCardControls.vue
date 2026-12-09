<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, watchEffect } from 'vue'
import { GripVertical, Move } from 'lucide-vue-next'
import type { VibeItem } from '../types'
import { useSelectionContext } from './useSelectionContext'

const props = defineProps<{ item: VibeItem; headerHeight?: number }>()
const context = useSelectionContext()
const controller = context?.controller
const root = shallowRef<HTMLElement | null>(null)
const article = shallowRef<HTMLElement | null>(null)
const selected = computed(() => {
  // The controller's membership map is intentionally private, so track its snapshot.
  void controller?.state.selectedIds
  return controller?.isSelected(props.item.postId) ?? false
})
// Label the card's own item; looking it up in the feed would recompute every
// card's label whenever the feed changes.
const label = computed(() => controller?.selectionOptions.getLabel?.(props.item) ?? String(props.item.postId))
const implicit = computed(() => controller?.selectionOptions.activation === 'card-chrome')
const showCheckbox = computed(() => controller?.enabled && (controller.selectionOptions.checkboxVisibility === 'selection'
  ? controller.state.count > 0 : controller.state.mode !== 'browse' || selected.value))
const arranging = computed(() => controller?.state.mode === 'arrange')
const moveAllowed = computed(() => {
  void controller?.state.selectedIds
  return controller?.getMoveIds(props.item.postId) !== null
})
function startDrag(event: DragEvent): void {
  if (!context?.startDrag(props.item.postId, event)) event.preventDefault()
}
async function beginSelection(): Promise<void> {
  controller?.toggle(props.item.postId)
  await nextTick()
  root.value?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
}

function dragOver(event: DragEvent): void {
  const source = context?.dragSource.value
  if (!context || source === null || source === undefined || !arranging.value) return
  const ids = controller?.getMoveIds(source)
  if (!ids || ids.some((id) => String(id) === String(props.item.postId))) return
  event.preventDefault()
  event.stopPropagation()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  const rect = article.value?.getBoundingClientRect()
  context.dropTarget.value = props.item.postId
  context.dropPosition.value = rect && event.clientY > rect.top + rect.height / 2 ? 'after' : 'before'
}

function dragLeave(event: DragEvent): void {
  if (event.relatedTarget instanceof Node && article.value?.contains(event.relatedTarget)) return
  if (context && String(context.dropTarget.value) === String(props.item.postId)) context.dropTarget.value = null
}

function drop(event: DragEvent): void {
  if (!context || !controller || String(context.dropTarget.value) !== String(props.item.postId)) return
  const source = context.dragSource.value
  if (source === null) return
  event.preventDefault()
  event.stopPropagation()
  const position = context.dropPosition.value
  context.endDrag()
  void controller.reorder(source, props.item.postId, position)
}

onMounted(() => {
  article.value = root.value?.closest<HTMLElement>('.media-card') ?? null
  article.value?.addEventListener('dragover', dragOver)
  article.value?.addEventListener('dragleave', dragLeave)
  article.value?.addEventListener('drop', drop)
})

watchEffect(() => {
  const card = article.value
  if (!card || !context) return
  card.classList.toggle('media-card--selected', selected.value)
  card.dataset.selectionSelected = String(selected.value)
  const isTarget = context.dropTarget.value !== null && String(context.dropTarget.value) === String(props.item.postId)
  if (isTarget) card.dataset.reorderTarget = context.dropPosition.value
  else delete card.dataset.reorderTarget
})

onBeforeUnmount(() => {
  article.value?.removeEventListener('dragover', dragOver)
  article.value?.removeEventListener('dragleave', dragLeave)
  article.value?.removeEventListener('drop', drop)
  article.value?.classList.remove('media-card--selected')
})
</script>

<template>
  <div v-if="controller" ref="root" class="vibe-selection-card-controls"
    :style="{ '--vibe-selection-card-top': `${headerHeight ?? 0}px` }" @click.stop @keydown.stop>
    <button v-if="implicit && !controller.state.count" type="button" class="vibe-selection-start"
      :disabled="controller.state.busy" :aria-label="`Select ${label}`" @click="beginSelection">Select</button>
    <label v-if="showCheckbox" class="vibe-selection-check">
      <input
        type="checkbox" :checked="selected" :aria-label="`Select ${label}`"
        :disabled="controller.state.busy" @change="controller.toggle(item.postId)"
      >
    </label>
    <div v-if="arranging" class="vibe-selection-move-controls">
      <button
        type="button" class="vibe-selection-icon" :aria-label="`Move ${label}`" :title="`Move ${label}`"
        :disabled="controller.state.busy || !moveAllowed" @click="context && (context.moveSource.value = item.postId)"
      ><Move :size="18" aria-hidden="true" /></button>
      <button
        type="button" class="vibe-selection-icon vibe-selection-grip" draggable="true"
        :aria-label="`Drag to move ${label}`" :title="`Drag to move ${label}`"
        :disabled="controller.state.busy || !moveAllowed"
        @dragstart.stop="startDrag"
      ><GripVertical :size="18" aria-hidden="true" /></button>
    </div>
  </div>
</template>
