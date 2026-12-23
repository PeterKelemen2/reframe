<script setup lang="ts">
import InputNumber from 'primevue/inputnumber'
import Slider from 'primevue/slider'
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import { decimals } from '@/components/summary/format'

import { type QualityBand, type QualityMode, roundToStep } from './encoders'

/**
 * A constant-quality value on the encoder's scale, with the recommended band bracketed under it. Emits
 * `update:modelValue` for every step of a drag or a key, and `commit` when the gesture ends.
 */
const props = defineProps<{
  mode: QualityMode
  modelValue: number
  /** The recommended band for the output size; `null`: none is known. */
  band: QualityBand | null
  /** The short side of the output picture that `band` is for. */
  lines: number | null
  inputId?: string
  labelledby?: string
  invalid?: boolean
  disabled?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: number]; commit: [] }>()

const { t, n, locale } = useI18n()
const endsId = `${useId()}-ends`

const digits = computed(() => {
  const fraction = String(props.mode.step).split('.')[1]
  return fraction === undefined ? 0 : fraction.length
})

function format(value: number): string {
  return decimals(value, digits.value, n)
}

function percent(value: number): number {
  const span = props.mode.max - props.mode.min
  return span <= 0 ? 0 : ((value - props.mode.min) / span) * 100
}

const bandStyle = computed(() => {
  const band = props.band
  if (band === null) return null
  const start = percent(Math.max(band.low, props.mode.min))
  const end = percent(Math.min(band.high, props.mode.max))
  return { left: `${start}%`, width: `${Math.max(end - start, 0)}%` }
})

const better = computed(() => props.mode.direction === 'lower_is_better')
/** The ends as shown, and in full for the handle's description. */
const ends = computed(() => {
  const quality = { short: t('video.quality.betterShort'), full: t('video.quality.better') }
  const smaller = t('video.quality.smaller')
  const size = { short: smaller, full: smaller }
  return better.value ? [quality, size] : [size, quality]
})
const inBand = computed(
  () =>
    props.band !== null &&
    props.modelValue >= props.band.low &&
    props.modelValue <= props.band.high,
)

function update(value: number | number[] | null | undefined): void {
  if (typeof value !== 'number' || Number.isNaN(value)) return
  const next = roundToStep(value, props.mode)
  if (next !== props.modelValue) emit('update:modelValue', next)
}

// PrimeVue's Slider moves one `step` for every key, PageUp and PageDown included: on x264's
// 0.1 scale that is 510 presses end to end. A page is 5 x264 RF, about 25 on the 0–255 scales.
const keySteps = computed(() => {
  const { min, max, step } = props.mode
  const unit = Math.max(1, Math.round((max - min) / 51))
  return { arrow: step < 1 ? 0.5 : step, page: 5 * unit }
})

function onKey(event: KeyboardEvent): void {
  if (props.disabled) return
  const { arrow, page } = keySteps.value
  const value = props.modelValue
  let next: number
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowDown':
      next = value - arrow
      break
    case 'ArrowRight':
    case 'ArrowUp':
      next = value + arrow
      break
    case 'PageDown':
      next = value - page
      break
    case 'PageUp':
      next = value + page
      break
    case 'Home':
      next = props.mode.min
      break
    case 'End':
      next = props.mode.max
      break
    default:
      return
  }
  event.preventDefault()
  event.stopPropagation()
  update(next)
}

function typed(value: number | null | undefined): void {
  update(value)
  emit('commit')
}
</script>

<template>
  <div class="quality-slider" :class="{ 'quality-slider--disabled': disabled }">
    <div class="quality-slider__row">
      <div class="quality-slider__track" @keydown.capture="onKey" @keyup="emit('commit')">
        <Slider
          class="quality-slider__slider"
          :model-value="modelValue"
          :min="mode.min"
          :max="mode.max"
          :step="mode.step"
          :disabled="disabled"
          :ariaLabelledby="labelledby"
          :pt="{
            handle: {
              'aria-valuetext': t('video.quality.valueText', {
                scale: mode.label,
                value: format(modelValue),
              }),
              'aria-describedby': endsId,
            },
          }"
          @update:model-value="update"
          @slideend="emit('commit')"
        />
      </div>
      <InputNumber
        class="quality-slider__input"
        :input-id="inputId"
        :model-value="modelValue"
        :min="mode.min"
        :max="mode.max"
        :step="mode.step"
        :min-fraction-digits="digits"
        :max-fraction-digits="digits"
        :prefix="`${mode.label} `"
        :locale="locale"
        :invalid="invalid"
        :disabled="disabled"
        @update:model-value="typed"
      />
    </div>
    <div v-if="bandStyle && band" class="quality-slider__bracket-row" aria-hidden="true">
      <span class="quality-slider__band" :style="bandStyle" data-band>
        <span class="quality-slider__band-range">{{
          t('video.quality.bandRange', { low: format(band.low), high: format(band.high) })
        }}</span>
      </span>
    </div>
    <div class="quality-slider__ends" aria-hidden="true">
      <span>{{ ends[0]!.short }}</span>
      <span>{{ ends[1]!.short }}</span>
    </div>
    <span :id="endsId" hidden>{{
      t('video.slider.ends', { start: ends[0]!.full, end: ends[1]!.full })
    }}</span>
    <p v-if="band !== null && lines !== null" class="quality-slider__band-note" data-band-note>
      <span class="quality-slider__swatch" aria-hidden="true" />
      {{
        t('video.quality.recommended', {
          lines,
          scale: mode.label,
          low: format(band.low),
          high: format(band.high),
        })
      }}
      <span v-if="!inBand" class="quality-slider__outside">{{ t('video.quality.outside') }}</span>
    </p>
  </div>
</template>

<style scoped>
.quality-slider {
  display: grid;
  gap: var(--rf-space-1);
}

.quality-slider__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 7.5rem;
  align-items: center;
  gap: var(--rf-space-4);
}

/* The recommended band is advice, not a state: an ink bracket under the track, as the Ink Note
   Rule asks, so green keeps meaning that something is fine. Under the track the handle never
   covers it, and its range is read where it is. */
.quality-slider {
  --quality-band-stroke: var(--rf-color-text-muted);
  /* The handle's target at an end of the track stays inside. */
  --quality-inset: max(var(--rf-space-2), calc(var(--rf-touch-target) / 2));
  --quality-number-room: calc(7.5rem + var(--rf-space-4));
}

.quality-slider__track {
  position: relative;
  margin-inline: var(--quality-inset);
}

/* The bracket and the ends line up with the track, left of the number field. */
.quality-slider__bracket-row {
  position: relative;
  height: 1.375rem;
  margin-inline: var(--quality-inset) calc(var(--quality-number-room) + var(--quality-inset));
  /* It lies over the lower part of the handle's target. */
  pointer-events: none;
}

.quality-slider__band {
  position: absolute;
  top: 0;
  height: 0.375rem;
  border: 1.5px solid var(--quality-band-stroke);
  border-top: none;
}

.quality-slider__band-range {
  position: absolute;
  top: 0.375rem;
  left: 50%;
  transform: translateX(-50%);
  color: var(--rf-color-text);
  font-family: var(--rf-font-mono);
  font-size: var(--rf-font-size-xs);
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
  white-space: nowrap;
}

/* Without a touch screen's margin: the number field makes the row as high as the handle's target,
   and the bracket stays close under the track. */
.quality-slider__slider {
  position: relative;
  margin: 0;
}

.quality-slider__input :deep(input) {
  width: 100%;
  font-family: var(--rf-font-mono);
  font-variant-numeric: tabular-nums;
  text-align: end;
}

.quality-slider__ends {
  display: flex;
  justify-content: space-between;
  gap: var(--rf-space-3);
  padding-inline: var(--quality-inset) calc(var(--quality-number-room) + var(--quality-inset));
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  white-space: nowrap;
}

.quality-slider__band-note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

/* The bracket in small, as a legend's key is the mark it explains. */
.quality-slider__swatch {
  width: 1rem;
  height: 0.375rem;
  border: 1.5px solid var(--quality-band-stroke);
  border-top: none;
}

.quality-slider__outside {
  color: var(--p-status-warn-color);
}

/* The wider insets make the ends' words wider than a narrow column: they may go on under the
   number field, and must not widen the row. */
@media (pointer: coarse) {
  .quality-slider {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* A phone: beside the number the slider is too short to aim on, so the number goes below. */
@container editor-panels (width < 30rem) {
  :root[data-layout='phone'] .quality-slider__row {
    display: contents;
  }

  /* Without the number beside it, the row is no taller than the track: room for the handle. */
  :root[data-layout='phone'] .quality-slider__track {
    padding-block: max(0.5rem, calc(var(--rf-touch-target) / 2)) 0.5rem;
  }

  :root[data-layout='phone'] .quality-slider__input {
    order: 1;
    justify-self: start;
    width: 9rem;
  }

  :root[data-layout='phone'] .quality-slider__bracket-row {
    margin-inline: var(--quality-inset);
  }

  :root[data-layout='phone'] .quality-slider__ends {
    padding-inline: var(--quality-inset);
    white-space: normal;
  }

  :root[data-layout='phone'] .quality-slider__band-note {
    display: block;
    order: 2;
  }

  :root[data-layout='phone'] .quality-slider__swatch {
    display: inline-block;
    margin-inline-end: var(--rf-space-2);
    vertical-align: middle;
  }
}
</style>
