<script setup lang="ts">
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import Message from 'primevue/message'
import SelectButton from 'primevue/selectbutton'
import { computed, ref, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import type { FrameLink } from '@/api/types'
import CropLoupe from '@/components/crop/CropLoupe.vue'
import CropOverlay from '@/components/dimensions/CropOverlay.vue'
import type { Edge } from '@/components/dimensions/grid'
import { useCropStore } from '@/stores/crop'
import { type SourcePoint, usePreviewStore, type ViewMode } from '@/stores/preview'

import { forgetFrame, type Picture, useSettledPicture } from './frameImages'
import ScrollStage from './ScrollStage.vue'
import SplitCompare from './SplitCompare.vue'
import { isTurned, shareOf } from './turned'
import { boxWidth } from './zoom'
import ZoomSelect from './ZoomSelect.vue'

defineProps<{
  /** The picture has the whole height, with its programme below; the rest is beside it. */
  beside?: boolean
}>()

defineSlots<{
  programme?(): unknown
  /** After the viewer's own controls. */
  default?(): unknown
}>()

const { t, n, locale } = useI18n()
const preview = usePreviewStore()
const crop = useCropStore()
const seekId = useId()

const views = computed(() =>
  (['source', 'output', 'split', 'side'] as const).map((value) => ({
    value,
    label: t(`preview.view.${value}`),
  })),
)

function time(seconds: number): string {
  return t('preview.seconds', { seconds: n(seconds, { maximumFractionDigits: 3 }) })
}

const position = computed(() => {
  const frame = preview.current
  if (frame === null) return null
  if (preview.index === null) return time(frame.timestamp)
  return t('preview.position', {
    n: preview.index + 1,
    count: preview.strip.length,
    time: time(frame.timestamp),
  })
})

// An image that failed and was not asked for again shows its state instead.
const broken = ref<string | null>(null)
watch(
  () => [preview.current?.url, preview.output?.url, preview.viewMode],
  () => {
    broken.value = null
  },
)

function failed(frame: FrameLink): void {
  forgetFrame(frame)
  if (!preview.imageFailed(frame)) broken.value = frame.url
}

interface ShownPicture extends Picture {
  view: ViewMode
}

/** The frames of the chosen view; `null` while the output frame is on its way. */
const wanted = computed<ShownPicture | null>(() => {
  const { current, output, viewMode: view } = preview
  if (current === null) return null
  if (view === 'source') return { view, frames: [current] }
  if (output === null) return null
  return { view, frames: view === 'output' ? [output] : [current, output] }
})
const { shown, settled, clear } = useSettledPicture(() => wanted.value, failed)

// The next output frame takes the last one's place while it renders, so the page does not jump.
const lastOutput = ref<FrameLink | null>(null)
watch(
  () => preview.output,
  (frame) => {
    if (frame !== null) lastOutput.value = frame
  },
)
watch(
  () => preview.sourceId,
  () => {
    lastOutput.value = null
    clear()
  },
  { flush: 'sync' },
)
const pendingBox = computed(() => {
  const source = preview.viewMode === 'source'
  const frame = (source ? null : lastOutput.value) ?? preview.current
  if (frame === null) return undefined
  const pictures = preview.viewMode === 'side' ? 2 : 1
  return {
    width: boxWidth(frame, preview.zoom, pictures),
    aspectRatio: `${frame.width * pictures} / ${frame.height}`,
  }
})

const hasFrames = computed(() => preview.sourceId !== null && !preview.noVideo)

// The button goes away while the frames are made: the stage, where they show, takes the focus.
const stage = useTemplateRef<{ focus(): void }>('stage')

function retry(again: () => unknown): void {
  stage.value?.focus()
  void again()
}

const seekValue = ref<number | null>(null)

function seek(): void {
  if (seekValue.value !== null) void preview.seek(seekValue.value)
}

/** Where a finger that drags a crop edge is, in the window. */
const finger = ref<{ x: number; y: number; turned: boolean } | null>(null)

/** The point of the crop line next to the finger, which can be a target's length beside it. */
function onEdge(edge: Edge, point: SourcePoint): SourcePoint {
  const { rect, sourceSize: size } = crop
  if (rect === null || size === null) return point
  switch (edge) {
    case 'top':
      return { ...point, y: rect.top }
    case 'bottom':
      return { ...point, y: size.height - rect.bottom }
    case 'left':
      return { ...point, x: rect.left }
    case 'right':
      return { ...point, x: size.width - rect.right }
  }
}

function pointerAt(event: PointerEvent): void {
  const touch = event.pointerType === 'touch'
  const edge = (event.target as HTMLElement).dataset.cropTarget as Edge | undefined
  // A finger elsewhere on the picture scrolls the page.
  if (touch && edge === undefined) return
  const layer = event.currentTarget as HTMLElement
  finger.value = touch ? { x: event.clientX, y: event.clientY, turned: isTurned(layer) } : null
  const frame = preview.current
  const share = shareOf(layer, event)
  if (frame === null || share === null) return
  const point = { x: share.x * frame.width, y: share.y * frame.height }
  preview.pointer = touch && edge !== undefined ? onEdge(edge, point) : point
}

// A render repeats the source's notes (how an HDR picture is mapped).
const notes = computed(() => [
  ...new Set([...preview.notes, ...(preview.viewMode === 'source' ? [] : preview.renderNotes)]),
])
</script>

<template>
  <div class="frame-viewer" :class="{ 'frame-viewer--beside': beside }">
    <div class="frame-viewer__top">
      <div v-if="hasFrames" class="frame-viewer__head">
        <h3 class="frame-viewer__title" data-field="frame-title">
          {{ t(`preview.title.${preview.viewMode}`) }}
        </h3>
        <ZoomSelect v-model="preview.zoom" data-field="zoom" />
      </div>
      <div v-if="hasFrames" class="frame-viewer__controls">
        <SelectButton
          :model-value="preview.viewMode"
          :options="views"
          option-label="label"
          option-value="value"
          :allow-empty="false"
          size="small"
          :pt="{ root: { 'aria-label': t('preview.view.label') } }"
          data-field="view-mode"
          @update:model-value="preview.viewMode = $event as ViewMode"
        />
      </div>
    </div>
    <div class="frame-viewer__main">
      <p v-if="preview.sourceId === null" class="frame-viewer__state" data-state="empty">
        {{ t('preview.empty') }}
      </p>
      <template v-else-if="preview.noVideo">
        <p class="frame-viewer__state" data-state="no-video">
          {{ t('preview.noVideo') }}
        </p>
        <slot name="programme" />
      </template>
      <template v-else>
        <!-- A tab stop while zoomed (the arrow keys scroll it); it keeps the focus while the next
           frame is on its way. -->
        <ScrollStage
          ref="stage"
          class="frame-viewer__stage"
          :class="{ 'frame-viewer__stage--pixels': preview.zoom !== 'fit' }"
          role="group"
          :label="t('preview.stage')"
          :tabindex="preview.zoom === 'fit' ? -1 : 0"
          data-field="stage"
          :data-view="preview.viewMode"
        >
          <p
            v-if="preview.loading && preview.strip.length === 0"
            class="frame-viewer__state"
            role="status"
            data-state="loading"
            aria-busy="true"
          >
            {{ t('preview.loading') }}
          </p>
          <div v-else-if="preview.error !== null" class="frame-viewer__state" data-state="error">
            <Message severity="error" :closable="false">
              {{ t('preview.failed', { reason: preview.error }) }}
            </Message>
            <Button
              :label="t('preview.retry')"
              severity="secondary"
              size="small"
              data-action="retry"
              @click="retry(preview.reload)"
            />
          </div>
          <p
            v-else-if="preview.current === null"
            class="frame-viewer__state"
            data-state="no-frames"
          >
            {{ t('preview.noFrames') }}
          </p>
          <p v-else-if="broken !== null" class="frame-viewer__state" data-state="image-failed">
            {{ t('preview.imageFailed') }}
          </p>
          <div
            v-else-if="preview.viewMode !== 'source' && preview.renderError !== null"
            class="frame-viewer__state"
            data-state="render-failed"
          >
            <Message severity="error" :closable="false">
              {{ t('preview.renderFailed', { reason: preview.renderError }) }}
            </Message>
            <Button
              :label="t('preview.retry')"
              severity="secondary"
              size="small"
              data-action="render-again"
              @click="retry(preview.renderAgain)"
            />
          </div>
          <template v-else>
            <div
              v-if="shown?.view === 'source'"
              class="frame-viewer__picture"
              :style="{
                width: boxWidth(shown.frames[0]!, preview.zoom),
                aspectRatio: `${shown.frames[0]!.width} / ${shown.frames[0]!.height}`,
              }"
            >
              <img
                class="frame-viewer__image"
                :src="shown.frames[0]!.url"
                :alt="t('preview.picture', { time: time(shown.frames[0]!.timestamp) })"
                draggable="false"
                decoding="sync"
                data-field="frame"
                @load="preview.imageLoaded(shown.frames[0]!)"
                @error="failed(shown.frames[0]!)"
              />
              <div
                class="frame-viewer__overlay"
                data-layer="overlay"
                @pointerdown="pointerAt"
                @pointermove="pointerAt"
                @pointerleave="preview.pointer = null"
              >
                <CropOverlay />
                <CropLoupe :finger="finger" />
              </div>
            </div>
            <img
              v-else-if="shown?.view === 'output'"
              class="frame-viewer__image"
              :style="{ width: boxWidth(shown.frames[0]!, preview.zoom) }"
              :src="shown.frames[0]!.url"
              :alt="t('preview.outputPicture', { time: time(shown.frames[0]!.timestamp) })"
              decoding="sync"
              data-field="output"
              @load="preview.imageLoaded(shown.frames[0]!)"
              @error="failed(shown.frames[0]!)"
            />
            <SplitCompare
              v-else-if="shown !== null"
              :style="{
                width: boxWidth(shown.frames[1]!, preview.zoom, shown.view === 'side' ? 2 : 1),
              }"
              :before="shown.frames[0]!"
              :after="shown.frames[1]!"
              :geometry="crop.geometry?.geometry ?? null"
              :layout="shown.view === 'side' ? 'side' : 'split'"
              :zoomed="preview.zoom !== 'fit'"
              @failed="failed"
              @loaded="preview.imageLoaded"
            />
            <Transition name="frame-viewer-wait">
              <p
                v-if="!settled"
                class="frame-viewer__state frame-viewer__pending"
                :style="pendingBox"
                role="status"
                :data-state="preview.viewMode === 'source' ? 'loading-frame' : 'rendering'"
                aria-busy="true"
              >
                {{
                  preview.viewMode === 'source' ? t('preview.loadingFrame') : t('preview.rendering')
                }}
              </p>
            </Transition>
          </template>
        </ScrollStage>
        <slot name="programme" />
      </template>
    </div>
    <div class="frame-viewer__rest">
      <p
        v-if="hasFrames && position !== null"
        class="frame-viewer__position"
        aria-live="polite"
        data-field="position"
      >
        {{ position }}
      </p>

      <form v-if="hasFrames" class="frame-viewer__seek" data-field="seek" @submit.prevent="seek">
        <label :for="seekId">{{ t('preview.seek.label') }}</label>
        <InputNumber
          v-model="seekValue"
          :locale="locale"
          :input-id="seekId"
          :min="0"
          :min-fraction-digits="0"
          :max-fraction-digits="3"
          :use-grouping="false"
          size="small"
        />
        <Button
          type="submit"
          :label="t('preview.seek.go')"
          severity="secondary"
          size="small"
          :loading="preview.seeking"
        />
      </form>
      <p
        v-if="preview.seekNote !== null"
        class="frame-viewer__note"
        role="alert"
        data-field="seek-note"
      >
        {{ preview.seekNote }}
      </p>
      <ul v-if="notes.length > 0" class="frame-viewer__notes" data-field="notes">
        <li v-for="note in notes" :key="note">{{ note }}</li>
      </ul>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.frame-viewer {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--rf-space-3);
}

/* The three parts lay their content out in the viewer, unless they stand beside each other. */
.frame-viewer:not(.frame-viewer--beside) > * {
  display: contents;
}

.frame-viewer__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--rf-space-2);
}

.frame-viewer__title {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  font-weight: var(--rf-font-weight-medium);
}

.frame-viewer__controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

/* Joined segments on the booth, the chosen one in an ink border on the selection tint: the
   picture keeps the colour, and the status bar keeps the one ink fill. */
.frame-viewer__controls :deep(.p-selectbutton) {
  --p-selectbutton-border-radius: var(--rf-radius-md);
  --p-togglebutton-sm-padding: 0;
  --p-togglebutton-content-sm-padding: 0.25rem 0.5rem;
  --p-togglebutton-background: transparent;
  --p-togglebutton-border-color: var(--p-form-field-border-color);
  --p-togglebutton-color: var(--rf-color-text);
  --p-togglebutton-hover-background: var(--rf-color-surface-hover);
  --p-togglebutton-hover-color: var(--rf-color-text);
  --p-togglebutton-checked-background: var(--p-highlight-background);
  --p-togglebutton-checked-border-color: var(--rf-color-primary);
  --p-togglebutton-checked-color: var(--p-highlight-color);
  --p-togglebutton-content-checked-background: transparent;
  --p-togglebutton-content-checked-shadow: none;

  background: transparent;
}

.frame-viewer__controls :deep(.p-togglebutton) {
  font-weight: var(--rf-font-weight-medium);
  white-space: nowrap;
}

.frame-viewer__controls :deep([data-field='view-mode']) {
  flex: 1 1 100%;
}

.frame-viewer__controls :deep([data-field='view-mode'] .p-togglebutton) {
  flex: 1 1 auto;
  min-height: var(--rf-touch-target);
}

.frame-viewer__state {
  display: grid;
  justify-items: start;
  gap: var(--rf-space-2);
  margin: 0;
  color: var(--rf-color-text-muted);
}

/* The picture and what says that the next one is on its way share one place. */
.frame-viewer__stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.frame-viewer__stage > * {
  grid-area: 1 / 1;
}

/* A frame that is there soon takes the last one's place at once, without a word between them. */
.frame-viewer-wait-enter-active {
  transition: opacity 0.15s ease 0.2s;
}

.frame-viewer-wait-leave-active {
  transition: opacity 0.3s ease;
}

.frame-viewer-wait-enter-from,
.frame-viewer-wait-leave-to {
  opacity: 0;
}

.frame-viewer__pending {
  z-index: 1;
  pointer-events: none;
  place-content: center;
  justify-items: center;
  max-width: none;
  border-radius: var(--rf-radius-sm);
  background: var(--rf-color-surface-hover);
}

.frame-viewer__picture,
.frame-viewer__pending,
.frame-viewer__stage > .frame-viewer__image,
.frame-viewer__stage > .split-compare {
  margin-inline: auto;
}

.frame-viewer__picture {
  position: relative;
  max-width: none;
  background: #000;
}

.frame-viewer__image {
  display: block;
  width: 100%;
  height: auto;
}

.frame-viewer__picture > .frame-viewer__image {
  height: 100%;
}

.frame-viewer__overlay {
  position: absolute;
  inset: 0;
}

.frame-viewer__position,
.frame-viewer__note {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  font-variant-numeric: tabular-nums;
}

/* At 100 % and more each source pixel is a block: smoothing would blur what is checked. */
.frame-viewer__stage--pixels :deep(img) {
  image-rendering: pixelated;
}

.frame-viewer__seek {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
}

.frame-viewer__seek :deep(:is(.p-button, .p-inputtext)),
.frame-viewer__state .p-button {
  min-height: var(--rf-touch-target);
}

.frame-viewer__seek label {
  font-size: var(--rf-font-size-sm);
}

.frame-viewer__seek :deep(.p-inputnumber-input) {
  width: 7rem;
}

.frame-viewer__notes {
  margin: 0;
  padding-left: var(--rf-space-4);
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

/* The height is the picture's: a long title takes its second line beside the zoom, not above it. */
:root[data-layout='phone'] .frame-viewer {
  gap: var(--rf-space-2);
}

:root[data-layout='phone'] .frame-viewer__head {
  flex-wrap: nowrap;
}

:root[data-layout='phone'] .frame-viewer__title {
  line-height: var(--rf-line-height-tight);
}

:root[data-layout='phone'] .zoom-select {
  flex: none;
}

/* A phone on its side: the title, the zoom and the views share one row. */
@container (width >= 40rem) {
  :root[data-layout='phone'] .frame-viewer:not(.frame-viewer--beside) {
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: var(--rf-space-4);
  }

  :root[data-layout='phone'] .frame-viewer > * > :deep(*) {
    grid-column: 1 / -1;
  }

  :root[data-layout='phone'] .frame-viewer__top > * {
    grid-column: auto;
  }
}

:root[data-layout='phone'] .frame-viewer--beside {
  grid-template-rows: auto minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr) var(--preview-side);
  gap: var(--rf-space-2) var(--rf-space-3);
  height: 100%;
}

.frame-viewer--beside .frame-viewer__main {
  display: flex;
  grid-row: 1 / -1;
  flex-direction: column;
  gap: var(--rf-space-2);
  min-width: 0;
  min-height: 0;
}

.frame-viewer--beside .frame-viewer__main > :deep(.programme-strip) {
  flex: none;
}

/* The picture is as large as the room that the programme leaves. */
.frame-viewer--beside .frame-viewer__stage {
  --picture-height: 100cqh;
  --stage-height: none;

  container-type: size;
  flex: 1;
  align-content: safe center;
}

.frame-viewer--beside :is(.frame-viewer__top, .frame-viewer__rest) {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-column: 2;
  gap: var(--rf-space-2);
}

.frame-viewer--beside .frame-viewer__seek :deep(.p-inputnumber-input) {
  width: 4rem;
}

/* Placed by hand: PrimeVue measures the window, not the turned column. */
[data-turned] .frame-viewer--beside :deep(.p-select-overlay) {
  inset: 100% 0 auto auto !important;
}

/* Below the dialog's title. */
.frame-viewer--beside .frame-viewer__top {
  container: frame-viewer-top / inline-size;
  padding-top: 2.5rem;
}

.frame-viewer--beside .frame-viewer__controls :deep(.p-selectbutton) {
  --p-togglebutton-content-sm-padding: 0.25rem;
}

/* Beside the picture of a small phone the four views take two rows. */
@container frame-viewer-top (width < 15.25rem) {
  .frame-viewer--beside .frame-viewer__controls :deep(.p-selectbutton) {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--rf-space-1);
  }

  .frame-viewer--beside .frame-viewer__controls :deep(.p-selectbutton > .p-togglebutton) {
    border-width: 1px;
    border-radius: var(--rf-radius-md);
  }
}

.frame-viewer--beside .frame-viewer__rest {
  align-content: start;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* Above the on-screen keyboard little height is left: the views give way, so that a field below
   them can scroll into sight. */
@media (height < 18rem) {
  :root[data-layout='phone'] .frame-viewer--beside {
    grid-template-rows: minmax(0, auto) minmax(5rem, 1fr);
  }

  .frame-viewer--beside .frame-viewer__top {
    min-height: 0;
    overflow-y: auto;
  }
}
</style>
