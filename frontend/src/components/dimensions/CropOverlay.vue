<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { computed, nextTick, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { capturePointer } from '@/components/media/zoom'
import { useCropStore } from '@/stores/crop'
import { useEditorStore } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

import { EDGES, type Edge, snapCrop } from './grid'

const { t } = useI18n()
const crop = useCropStore()
const editor = useEditorStore()
const ui = useUiStore()
const root = useTemplateRef<HTMLElement>('root')

/** Arrow presses per Shift + arrow press, and per Page Up or Page Down. */
const SHIFT_STEPS = 8
const INWARD: Record<Edge, string> = {
  top: 'ArrowDown',
  bottom: 'ArrowUp',
  left: 'ArrowRight',
  right: 'ArrowLeft',
}
const OUTWARD: Record<Edge, string> = {
  top: 'ArrowUp',
  bottom: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
}

const shown = computed(
  () =>
    ui.activeTab === 'dimensions' &&
    crop.pictureEditable &&
    crop.rect !== null &&
    crop.sourceSize !== null,
)

// Handles that go away with the focus (an undo past *Manual*) hand it to the crop mode.
watch(
  () => crop.editable,
  async (editable) => {
    const focused = document.activeElement
    if (editable || !(focused instanceof HTMLElement) || !root.value?.contains(focused)) return
    await nextTick()
    document.querySelector<HTMLElement>('[data-control="crop-mode"] [aria-pressed="true"]')?.focus()
  },
)

/** Each edge in percent of the picture's box. */
const inset = computed<Record<Edge, number>>(() => {
  const rect = crop.rect
  const size = crop.sourceSize
  if (rect === null || size === null) return { top: 0, bottom: 0, left: 0, right: 0 }
  return {
    top: (rect.top / size.height) * 100,
    bottom: (rect.bottom / size.height) * 100,
    left: (rect.left / size.width) * 100,
    right: (rect.right / size.width) * 100,
  }
})

const across = (edge: Edge) => edge === 'left' || edge === 'right'

/** Where the crop lines are, for the handles and their touch targets. */
const lines = computed<Record<string, string>>(() => {
  const { top, bottom, left, right } = inset.value
  return {
    '--crop-top': `${top}%`,
    '--crop-bottom': `${100 - bottom}%`,
    '--crop-left': `${left}%`,
    '--crop-right': `${100 - right}%`,
    '--crop-middle-x': `${(left + 100 - right) / 2}%`,
    '--crop-middle-y': `${(top + 100 - bottom) / 2}%`,
  }
})

function move(edge: Edge, value: number, key: string): void {
  if (crop.rect === null) return
  crop.setRect({ ...crop.rect, [edge]: value }, { coalesce: key, quiet: true })
}

/** The largest crop of `edge` that leaves a picture, with the other edges as they are. */
function maxOf(edge: Edge): number {
  const { rect, grid, sourceSize } = crop
  if (rect === null || grid === null || sourceSize === null) return 0
  const size = across(edge) ? sourceSize.width : sourceSize.height
  return snapCrop({ ...rect, [edge]: size }, rect, grid).rect[edge]
}

/**
 * The arrows move a handle where they point. Page Up and Page Down move the top and bottom
 * handles the same way, and the left and right ones inward and outward (the slider's value).
 */
function directionOf(edge: Edge, key: string): number {
  if (key === INWARD[edge]) return 1
  if (key === OUTWARD[edge]) return -1
  if (key !== 'PageUp' && key !== 'PageDown') return 0
  const up = key === 'PageUp'
  if (across(edge)) return up ? 1 : -1
  return (edge === 'bottom') === up ? 1 : -1
}

function onKey(edge: Edge, event: KeyboardEvent): void {
  const paging = event.key === 'PageUp' || event.key === 'PageDown'
  const ends = event.key === 'Home' || event.key === 'End'
  if (!event.key.startsWith('Arrow') && !paging && !ends) return
  // The panel's ←/→ step through the frames and its keys scroll; on a handle they move the edge.
  event.preventDefault()
  event.stopPropagation()
  const grid = crop.grid
  if (grid === null || crop.rect === null) return
  const key = `crop.keys.${edge}`
  if (ends) {
    move(edge, event.key === 'Home' ? 0 : maxOf(edge), key)
    return
  }
  const direction = directionOf(edge, event.key)
  if (direction === 0) return
  const steps = paging || event.shiftKey ? SHIFT_STEPS : 1
  const step = (across(edge) ? grid.stepX : grid.stepY) * steps
  move(edge, crop.rect[edge] + direction * step, key)
}

interface Drag {
  edge: Edge
  key: string
  pointer: number
  target: HTMLElement
  /** From the edge to where the finger took it: the target reaches past the line. */
  offset: number
}

let drag: Drag | null = null
let drags = 0

/** How much of `edge` the picture loses when its line is under the pointer. */
function valueAt(edge: Edge, event: PointerEvent): number | null {
  const box = root.value?.getBoundingClientRect()
  const size = crop.sourceSize
  if (!box || box.width === 0 || box.height === 0 || size === null) return null
  const x = ((event.clientX - box.left) / box.width) * size.width
  const y = ((event.clientY - box.top) / box.height) * size.height
  return { top: y, bottom: size.height - y, left: x, right: size.width - x }[edge]
}

function onPointerDown(edge: Edge, event: PointerEvent): void {
  if (event.button !== 0) return
  event.preventDefault()
  // A second finger moves nothing while the first has an edge.
  if (drag !== null) return
  const target = event.currentTarget as HTMLElement
  capturePointer(target, event)
  root.value
    ?.querySelector<HTMLElement>(`[data-crop-handle="${edge}"]`)
    ?.focus({ preventScroll: true })
  const at = event.pointerType === 'touch' ? valueAt(edge, event) : null
  const offset = at === null ? 0 : at - (crop.rect?.[edge] ?? 0)
  drags += 1
  drag = { edge, key: `crop.drag.${drags}`, pointer: event.pointerId, target, offset }
}

function onPointerMove(event: PointerEvent): void {
  if (drag === null || event.pointerId !== drag.pointer) return
  const value = valueAt(drag.edge, event)
  if (value !== null) move(drag.edge, Math.round(value - drag.offset), drag.key)
}

function endDrag(): void {
  if (drag === null) return
  const { target, pointer } = drag
  drag = null
  if (target.hasPointerCapture?.(pointer)) target.releasePointerCapture(pointer)
  editor.endCoalescing()
}

function onPointerEnd(event: PointerEvent): void {
  if (event.pointerId === drag?.pointer) endDrag()
}

// A turned phone draws the picture elsewhere: the finger is not on the edge any more.
useEventListener(window, 'resize', endDrag)
// Handles that are gone tell no end of their drag.
watch(() => shown.value && crop.editable, endDrag)
</script>

<template>
  <div v-if="shown" ref="root" class="crop-overlay" :style="lines" data-overlay="crop">
    <div
      class="crop-overlay__removed"
      :style="{ top: 0, left: 0, right: 0, height: `${inset.top}%` }"
    />
    <div
      class="crop-overlay__removed"
      :style="{ bottom: 0, left: 0, right: 0, height: `${inset.bottom}%` }"
    />
    <div
      class="crop-overlay__removed"
      :style="{
        top: `${inset.top}%`,
        bottom: `${inset.bottom}%`,
        left: 0,
        width: `${inset.left}%`,
      }"
    />
    <div
      class="crop-overlay__removed"
      :style="{
        top: `${inset.top}%`,
        bottom: `${inset.bottom}%`,
        right: 0,
        width: `${inset.right}%`,
      }"
    />
    <div
      class="crop-overlay__frame"
      :style="{
        top: `${inset.top}%`,
        bottom: `${inset.bottom}%`,
        left: `${inset.left}%`,
        right: `${inset.right}%`,
      }"
    />
    <template v-if="crop.editable && crop.rect !== null && crop.sourceSize !== null">
      <div
        v-for="edge in EDGES"
        :key="edge"
        class="crop-overlay__handle"
        :class="[
          `crop-overlay__handle--${across(edge) ? 'across' : 'down'}`,
          `crop-overlay__handle--${edge}`,
        ]"
        role="slider"
        tabindex="0"
        :aria-label="t('dimensions.overlay.handle', { edge: t(`dimensions.crop.edges.${edge}`) })"
        :aria-orientation="across(edge) ? 'horizontal' : 'vertical'"
        :aria-valuenow="crop.rect[edge]"
        aria-valuemin="0"
        :aria-valuemax="maxOf(edge)"
        :aria-valuetext="t('dimensions.overlay.handleValue', { value: crop.rect[edge] })"
        :data-crop-handle="edge"
        @keydown="onKey(edge, $event)"
        @blur="editor.endCoalescing()"
        @pointerdown="onPointerDown(edge, $event)"
        @pointermove="onPointerMove"
        @pointerup="onPointerEnd"
        @pointercancel="onPointerEnd"
        @lostpointercapture="onPointerEnd"
      />
      <div
        v-for="edge in EDGES"
        :key="`${edge}-target`"
        class="crop-overlay__target"
        :class="`crop-overlay__target--${edge}`"
        aria-hidden="true"
        :data-crop-target="edge"
        @pointerdown="onPointerDown(edge, $event)"
        @pointermove="onPointerMove"
        @pointerup="onPointerEnd"
        @pointercancel="onPointerEnd"
        @lostpointercapture="onPointerEnd"
      />
    </template>
  </div>
</template>

<style scoped>
.crop-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.crop-overlay__removed {
  position: absolute;
  background: rgb(0 0 0 / 55%);
}

/* Light and dark lines together stay visible on any picture. */
.crop-overlay__frame {
  position: absolute;
  outline: 1px solid rgb(255 255 255 / 90%);
  box-shadow: 0 0 0 2px rgb(0 0 0 / 60%);
}

.crop-overlay__handle {
  position: absolute;
  border: 1px solid rgb(0 0 0 / 70%);
  border-radius: 999px;
  background: rgb(255 255 255 / 95%);
  pointer-events: auto;
  touch-action: none;
}

/* Each handle sits on the kept side of its line, so that it stays inside the picture's box
   (the stage clips what is outside) even with no crop on that edge. */
.crop-overlay__handle--top {
  top: var(--crop-top);
  left: var(--crop-middle-x);
  transform: translate(-50%, 0);
}

.crop-overlay__handle--bottom {
  top: var(--crop-bottom);
  left: var(--crop-middle-x);
  transform: translate(-50%, -100%);
}

.crop-overlay__handle--left {
  top: var(--crop-middle-y);
  left: var(--crop-left);
  transform: translate(0, -50%);
}

.crop-overlay__handle--right {
  top: var(--crop-middle-y);
  left: var(--crop-right);
  transform: translate(-100%, -50%);
}

.crop-overlay__handle--down {
  width: 2.5rem;
  height: 0.75rem;
  cursor: ns-resize;
}

.crop-overlay__handle--across {
  width: 0.75rem;
  height: 2.5rem;
  cursor: ew-resize;
}

/* White inside black, as the crop frame: one of them stands out on any picture. */
.crop-overlay__handle:focus-visible {
  outline: 3px solid #fff;
  outline-offset: 0;
  box-shadow: 0 0 0 6px #000;
}

.crop-overlay__target {
  display: none;
}

/* On a touch screen each handle has a target of a finger's size. The four stand around one cross:
   the top and bottom ones in its column, the left and right ones beside it. So they lie on the
   kept side of their lines and inside the picture, and move apart, with their handles, where the
   lines are too close or at the picture's edge. */
@media (pointer: coarse) {
  .crop-overlay {
    --target: var(--rf-touch-target);
    --column: clamp(1.5 * var(--target), var(--crop-middle-x), 100% - 1.5 * var(--target));
    --row: clamp(var(--target), var(--crop-middle-y), 100% - var(--target));
    --side: clamp(0.5 * var(--target), var(--crop-middle-y), 100% - 0.5 * var(--target));
  }

  .crop-overlay__target {
    position: absolute;
    display: block;
    width: var(--target);
    height: var(--target);
    pointer-events: auto;
    /* A drag moves the edge; two fingers still zoom the page. */
    touch-action: pinch-zoom;
    user-select: none;
    -webkit-touch-callout: none;
    -webkit-user-select: none;
  }

  .crop-overlay__target--top,
  .crop-overlay__target--bottom {
    left: var(--column);
    transform: translateX(-50%);
  }

  .crop-overlay__target--top {
    top: min(var(--crop-top), var(--row) - var(--target));
  }

  .crop-overlay__target--bottom {
    top: max(var(--crop-bottom) - var(--target), var(--row));
  }

  .crop-overlay__target--left,
  .crop-overlay__target--right {
    top: var(--side);
    transform: translateY(-50%);
  }

  .crop-overlay__target--left {
    left: min(var(--crop-left), var(--column) - 1.5 * var(--target));
  }

  .crop-overlay__target--right {
    left: max(var(--crop-right) - var(--target), var(--column) + 0.5 * var(--target));
  }

  .crop-overlay__handle {
    pointer-events: none;
  }

  .crop-overlay__handle--top,
  .crop-overlay__handle--bottom {
    left: var(--column);
  }

  .crop-overlay__handle--top {
    top: min(var(--crop-top), var(--row) - 0.75rem);
  }

  .crop-overlay__handle--bottom {
    top: max(var(--crop-bottom), var(--row) + 0.75rem);
  }

  .crop-overlay__handle--left,
  .crop-overlay__handle--right {
    top: var(--side);
  }

  .crop-overlay__handle--left {
    left: min(var(--crop-left), var(--column) - 0.5 * var(--target) - 0.75rem);
  }

  .crop-overlay__handle--right {
    left: max(var(--crop-right), var(--column) + 0.5 * var(--target) + 0.75rem);
  }
}
</style>
