<script setup lang="ts">
import Select from 'primevue/select'
import { computed, inject, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Zoom } from '@/stores/preview'

import { TURNED } from './turned'

const zoom = defineModel<Zoom>({ required: true })

const { t } = useI18n()
const labelId = useId()
const turned = inject(TURNED, ref(false))
const options = computed(() =>
  (['fit', 1, 2] as const).map((value) => ({
    value,
    label: t(`preview.zoom.${value === 'fit' ? 'fit' : value * 100}`),
  })),
)
</script>

<template>
  <span class="zoom-select">
    <span :id="labelId" class="zoom-select__label">{{ t('preview.zoom.label') }}</span>
    <Select
      v-model="zoom"
      :options="options"
      option-label="label"
      option-value="value"
      size="small"
      :append-to="turned ? 'self' : 'body'"
      :ariaLabelledby="labelId"
    />
  </span>
</template>

<style scoped>
.zoom-select {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-2);
}

.zoom-select .p-select {
  align-items: center;
  min-height: var(--rf-touch-target);
}

.zoom-select__label {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}
</style>
