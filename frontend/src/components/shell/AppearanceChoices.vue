<script setup lang="ts">
import SelectButton from 'primevue/selectbutton'
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import { type Density, type ThemeChoice, useTheme } from '@/composables/useTheme'

const { t } = useI18n()
const appearance = useTheme()
const id = useId()

const themes = computed<{ value: ThemeChoice; label: string }[]>(() => [
  { value: 'system', label: t('shell.theme.system') },
  { value: 'light', label: t('shell.theme.light') },
  { value: 'dark', label: t('shell.theme.dark') },
])
const densities = computed<{ value: Density; label: string }[]>(() => [
  { value: 'comfortable', label: t('shell.theme.comfortable') },
  { value: 'compact', label: t('shell.theme.compact') },
])

const theme = computed({
  get: () => appearance.theme.value,
  set: (value: ThemeChoice) => appearance.setTheme(value),
})
const density = computed({
  get: () => appearance.density.value,
  set: (value: Density) => appearance.setDensity(value),
})
</script>

<template>
  <div class="appearance-choices">
    <span :id="`${id}-theme`" class="appearance-choices__label">{{ t('shell.theme.theme') }}</span>
    <SelectButton
      v-model="theme"
      class="appearance-choices__theme"
      :options="themes"
      option-label="label"
      option-value="value"
      :allow-empty="false"
      :ariaLabelledby="`${id}-theme`"
    />
    <span :id="`${id}-density`" class="appearance-choices__label">{{
      t('shell.theme.density')
    }}</span>
    <SelectButton
      v-model="density"
      class="appearance-choices__density"
      :options="densities"
      option-label="label"
      option-value="value"
      :allow-empty="false"
      :ariaLabelledby="`${id}-density`"
    />
  </div>
</template>

<style scoped>
.appearance-choices {
  display: grid;
  gap: var(--rf-space-2);
}

.appearance-choices__label {
  font-weight: var(--rf-font-weight-medium);
}
</style>
