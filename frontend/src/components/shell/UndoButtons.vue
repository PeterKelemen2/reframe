<script setup lang="ts">
import { Redo2, Undo2 } from '@lucide/vue'
import Button from 'primevue/button'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { vTooltip } from '@/components/base/tooltip'
import { useUndo } from '@/composables/useUndo'

/** The editor's undo and redo, for the pointer: the keys are `Ctrl+Z` and `Ctrl+Y`. */
const { t } = useI18n()
const { canUndo, canRedo, undo, redo } = useUndo()

const undoTip = computed(() =>
  t('shell.workspace.shortcut', { action: t('shell.workspace.undo'), key: t('shell.keys.undo') }),
)
const redoTip = computed(() =>
  t('shell.workspace.shortcut', { action: t('shell.workspace.redo'), key: t('shell.keys.redo') }),
)
</script>

<template>
  <div class="undo-buttons">
    <Button
      v-tooltip.bottom="undoTip"
      size="small"
      severity="secondary"
      text
      :aria-label="t('shell.workspace.undo')"
      aria-keyshortcuts="Control+Z"
      :disabled="!canUndo"
      data-action="undo"
      @click="undo"
    >
      <template #icon>
        <Undo2 :size="18" aria-hidden="true" />
      </template>
    </Button>
    <Button
      v-tooltip.bottom="redoTip"
      size="small"
      severity="secondary"
      text
      :aria-label="t('shell.workspace.redo')"
      aria-keyshortcuts="Control+Y"
      :disabled="!canRedo"
      data-action="redo"
      @click="redo"
    >
      <template #icon>
        <Redo2 :size="18" aria-hidden="true" />
      </template>
    </Button>
  </div>
</template>

<style scoped>
.undo-buttons {
  display: flex;
  gap: var(--rf-space-1);
}

:root[data-layout='phone'] .undo-buttons {
  gap: 0;
}

:root[data-layout='phone'] .undo-buttons .p-button {
  min-width: max(2.25rem, var(--rf-touch-target));
  min-height: max(2.25rem, var(--rf-touch-target));
}
</style>
