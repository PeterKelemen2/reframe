<script setup lang="ts">
import { RotateCcw } from '@lucide/vue'
import Button from 'primevue/button'
import Slider from 'primevue/slider'
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import type { ChoiceSetting } from './encoders'

/** The encoder's speed presets, fastest first; `null` is the encoder's default. */
const props = defineProps<{
  setting: ChoiceSetting
  modelValue: string | null
  inputId?: string
  labelledby?: string
  disabled?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: string | null]; commit: [] }>()

const { t } = useI18n()
const endsId = `${useId()}-ends`

const choices = computed(() => props.setting.choices)
const index = computed(() => {
  const own = choices.value.findIndex((choice) => choice.value === props.modelValue)
  if (own !== -1) return own
  const fallback = choices.value.findIndex((choice) => choice.value === props.setting.default)
  return fallback === -1 ? Math.floor((choices.value.length - 1) / 2) : fallback
})
const defaultChoice = computed(
  () => choices.value.find((choice) => choice.value === props.setting.default) ?? null,
)
const shown = computed(() => {
  if (props.modelValue === null) {
    return defaultChoice.value === null
      ? t('video.speed.encoderDefault')
      : t('video.speed.default', { label: defaultChoice.value.label })
  }
  return (
    choices.value.find((choice) => choice.value === props.modelValue)?.label ?? props.modelValue
  )
})

function update(value: number | number[]): void {
  if (typeof value !== 'number') return
  const choice = choices.value[Math.round(value)]
  if (choice !== undefined && choice.value !== props.modelValue) {
    emit('update:modelValue', choice.value)
  }
}

// A touch that the browser takes puts the slider back, and it knows no `null`.
let beforeTouch: string | null = null

function onTouchStart(event: TouchEvent): void {
  if (event.touches.length === 1) beforeTouch = props.modelValue
}

function onTouchCancel(): void {
  if (props.modelValue !== beforeTouch) emit('update:modelValue', beforeTouch)
}

function reset(): void {
  emit('update:modelValue', null)
  emit('commit')
}
</script>

<template>
  <div class="speed-preset">
    <div
      class="speed-preset__row"
      @keyup="emit('commit')"
      @touchstart.passive="onTouchStart"
      @touchcancel="onTouchCancel"
    >
      <Slider
        class="speed-preset__slider"
        :model-value="index"
        :min="0"
        :max="Math.max(choices.length - 1, 0)"
        :step="1"
        :disabled="disabled"
        :ariaLabelledby="labelledby"
        :pt="{ handle: { id: inputId, 'aria-valuetext': shown, 'aria-describedby': endsId } }"
        @update:model-value="update"
        @slideend="emit('commit')"
      />
      <output class="speed-preset__value" data-speed-value>{{ shown }}</output>
    </div>
    <div class="speed-preset__ends" aria-hidden="true">
      <span>{{ t('video.speed.speedEnd') }}</span>
      <span>{{ t('video.speed.compressionEnd') }}</span>
    </div>
    <span :id="endsId" hidden>{{
      t('video.slider.ends', { start: t('video.speed.faster'), end: t('video.speed.slower') })
    }}</span>
    <Button
      v-if="modelValue !== null"
      class="speed-preset__reset"
      severity="secondary"
      text
      size="small"
      :label="t('video.speed.useDefault')"
      :disabled="disabled"
      @click="reset"
    >
      <template #icon><RotateCcw :size="16" aria-hidden="true" /></template>
    </Button>
  </div>
</template>

<style scoped>
.speed-preset {
  display: grid;
  gap: var(--rf-space-1);
  justify-items: start;
}

.speed-preset__row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 7.5rem;
  align-items: center;
  gap: var(--rf-space-4);
  width: 100%;
}

.speed-preset__slider {
  margin-inline: var(--rf-space-2);
}

.speed-preset__value {
  font-weight: var(--rf-font-weight-medium);
}

.speed-preset__ends {
  display: flex;
  justify-content: space-between;
  gap: var(--rf-space-3);
  width: 100%;
  padding-inline: var(--rf-space-2) calc(7.5rem + var(--rf-space-4) + var(--rf-space-2));
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  white-space: nowrap;
}

/* A phone: the chosen preset goes above the slider, which gets the whole width. */
@container editor-panels (width < 30rem) {
  :root[data-layout='phone'] .speed-preset__row {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--rf-space-2);
  }

  :root[data-layout='phone'] .speed-preset__value {
    order: -1;
  }

  :root[data-layout='phone'] .speed-preset__slider {
    margin-block: 0.5rem;
  }

  :root[data-layout='phone'] .speed-preset__ends {
    padding-inline: var(--rf-space-2);
  }
}
</style>
