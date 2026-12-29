<script setup lang="ts">
import SelectButton from 'primevue/selectbutton'
import { computed, nextTick, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { useSourcesStore } from '@/stores/sources'
import { useUiStore, WORKSPACE_PARTS, type WorkspacePart } from '@/stores/ui'

/** The phone's switch between the workspace's parts. */
const { t } = useI18n()
const ui = useUiStore()
const sources = useSourcesStore()

interface PartOption {
  value: WorkspacePart
  label: string
  disabled: boolean
}

// Without an open file the editor and the preview have nothing to show.
const options = computed<PartOption[]>(() =>
  WORKSPACE_PARTS.map((value) => ({
    value,
    label: t(`shell.workspace.parts.${value}`),
    disabled: value !== 'sources' && sources.active === null,
  })),
)

// PrimeVue tells a button of the row apart only by its label.
const pt = computed(() => ({
  root: { 'aria-label': t('shell.workspace.parts.label') },
  pcToggleButton: {
    root: ({ props }: { props: { onLabel: string } }) => ({
      'data-part': options.value.find((option) => option.label === props.onLabel)?.value,
    }),
  },
}))

const root = useTemplateRef<HTMLElement>('root')

function show(part: WorkspacePart): void {
  ui.choosePart(part)
  // Safari gives a tapped button no focus: it would stay on a field in the part that goes.
  void nextTick(() => {
    if (root.value?.contains(document.activeElement)) return
    root.value?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true })
  })
}
</script>

<template>
  <div ref="root" class="workspace-parts">
    <SelectButton
      :model-value="ui.part"
      :options="options"
      option-label="label"
      option-value="value"
      option-disabled="disabled"
      :allow-empty="false"
      :pt="pt"
      @update:model-value="show"
    />
  </div>
</template>

<style scoped>
.workspace-parts :deep(.p-selectbutton) {
  display: flex;
  /* With large text the names take a second row: none is cut. */
  flex-wrap: wrap;
  /* Until a file is open two of three are disabled: the tray stays whole under them. */
  --p-togglebutton-disabled-background: var(--p-togglebutton-background);
  --p-togglebutton-disabled-border-color: var(--p-togglebutton-border-color);
}

.workspace-parts :deep(.p-togglebutton) {
  flex: 1 1 0;
  min-width: max-content;
  min-height: max(2.25rem, var(--rf-touch-target));
  font-size: var(--rf-font-size-sm);
}

.workspace-parts :deep(.p-togglebutton-content) {
  /* The shortest name still gives a button as wide as a finger. */
  min-width: 2.5rem;
  padding-inline: var(--rf-space-1);
}

.workspace-parts :deep(.p-togglebutton:disabled .p-togglebutton-label) {
  opacity: 0.5;
}
</style>
