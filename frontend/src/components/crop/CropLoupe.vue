<script setup lang="ts">
import { computed, onBeforeUnmount, useTemplateRef, watch } from 'vue'

import { NO_CROP } from '@/components/dimensions/grid'
import { useCropStore } from '@/stores/crop'
import { usePreviewStore } from '@/stores/preview'
import { useUiStore } from '@/stores/ui'

import { useFrameBitmap } from './frames'
import { drawView, LOUPE_SIZE, loupeView, prepareCanvas, viewLayout } from './magnifier'

/** The source pixels under the pointer, magnified, in manual crop on the Dimensions tab. */
const props = defineProps<{
  /** Where the finger is on the window: the loupe keeps clear of it. */
  finger?: { x: number; y: number; turned: boolean } | null
}>()

const preview = usePreviewStore()
const crop = useCropStore()
const ui = useUiStore()

const active = computed(() => ui.activeTab === 'dimensions' && crop.editable)
const { bitmap } = useFrameBitmap(() => (active.value ? preview.current : null))
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')

/** Above the finger, else beside it, else below it: wherever the window has room. */
function clearOf(finger: { x: number; y: number }): { left: string; top: string } {
  const half = LOUPE_SIZE / 2 + 2
  const reach = half + 40
  const { innerWidth, innerHeight } = window
  const within = (at: number, extent: number) => Math.max(half, Math.min(at, extent - half))
  let left = within(finger.x, innerWidth)
  let top = finger.y - reach
  if (top < half) {
    const beside = [finger.x - reach, finger.x + reach].find((x) => x === within(x, innerWidth))
    left = beside ?? left
    top = beside === undefined ? finger.y + reach : within(finger.y, innerHeight)
  }
  return { left: `${left}px`, top: `${top}px` }
}

const position = computed(() => {
  const point = preview.pointer
  const size = crop.sourceSize
  if (point === null || size === null || bitmap.value === null) return null
  if (props.finger) return clearOf(props.finger)
  return {
    left: `${(point.x / size.width) * 100}%`,
    top: `${(point.y / size.height) * 100}%`,
  }
})

function draw(): void {
  const point = preview.pointer
  const size = crop.sourceSize
  const image = bitmap.value
  if (canvas.value === null || point === null || size === null || image === null) return
  const view = loupeView(point)
  const layout = viewLayout(view, crop.rect ?? NO_CROP, size)
  drawView(
    prepareCanvas(canvas.value, layout.width, layout.height),
    image,
    layout,
    view.zoom,
    false,
  )
}

// Pointer events come faster than the screen shows them: draw once per frame, the last position.
let pending = 0
function schedule(): void {
  if (pending !== 0) return
  pending = requestAnimationFrame(() => {
    pending = 0
    draw()
  })
}

watch([position, () => crop.rect], schedule, { flush: 'post' })
onBeforeUnmount(() => cancelAnimationFrame(pending))
</script>

<template>
  <!-- Out of the picture's box for a finger: the box is too small for both, and cuts what
       is outside it. -->
  <Teleport to="body" :disabled="!finger">
    <div
      v-if="position !== null"
      class="crop-loupe"
      :class="{ 'crop-loupe--window': finger, 'crop-loupe--turned': finger?.turned }"
      :style="position"
      aria-hidden="true"
      data-crop-loupe
    >
      <canvas
        ref="canvas"
        class="crop-loupe__canvas"
        :style="{ width: `${LOUPE_SIZE}px`, height: `${LOUPE_SIZE}px` }"
      />
    </div>
  </Teleport>
</template>

<style scoped>
.crop-loupe {
  position: absolute;
  overflow: hidden;
  border: 2px solid #fff;
  border-radius: 50%;
  corner-shape: round;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.6);
  background: #000;
  transform: translate(-50%, -50%);
  pointer-events: none;
}

/* Over the large preview, whose dialog is on the body too. */
.crop-loupe--window {
  position: fixed;
  z-index: 10000;
}

/* The picture under the finger is drawn a quarter turn clockwise. */
.crop-loupe--turned {
  rotate: 90deg;
}

.crop-loupe__canvas {
  display: block;
  image-rendering: pixelated;
}
</style>
