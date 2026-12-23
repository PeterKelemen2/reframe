<script setup lang="ts">
// Under the editor's tabs: says that the edits go to the shown file only, on every tab.
import { FilePen } from '@lucide/vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { useEditorStore } from '@/stores/editor'

import { useFileOnly } from './fileOnly'

const { t } = useI18n()
const editor = useEditorStore()
const fileOnly = useFileOnly()

/** `group`, `file:E05`, or null outside group editing. */
const mode = computed(() => {
  if (editor.target?.kind !== 'group') return null
  return fileOnly.value === null ? 'group' : `file:${fileOnly.value.label}`
})

// The live region stays on the page; its text changes only when the scope does, so that opening
// a group or a file says nothing.
const announced = ref('')
watch(mode, (now, before) => {
  if (now === null || before === null) return
  announced.value =
    fileOnly.value === null
      ? t('group.fileOnly.announceGroup')
      : t('group.fileOnly.announceFile', { label: fileOnly.value.label })
})
</script>

<template>
  <div class="file-only-note-root">
    <p v-if="fileOnly" class="file-only-note" data-state="file-only">
      <FilePen class="file-only-note__icon" :size="16" aria-hidden="true" />
      <span class="file-only-note__text" data-field="file-only">
        <strong>{{ t('group.fileOnly.note', { label: fileOnly.label }) }}</strong>
        {{ ' ' }}
        <span class="file-only-note__others">{{
          t('group.fileOnly.others', { count: fileOnly.others }, fileOnly.others)
        }}</span>
      </span>
    </p>
    <span class="rf-sr-only" role="status" data-field="scope-announcement">{{ announced }}</span>
  </div>
</template>

<style scoped>
/* Between the tabs and their panels, which take the height that is left. */
.file-only-note-root {
  flex: none;
}

.file-only-note {
  display: flex;
  align-items: center;
  gap: var(--rf-space-2);
  margin: 0;
  padding: var(--rf-space-1) var(--rf-space-4);
  border-bottom: 1px solid var(--rf-color-border);
  /* The same tint as the banner in this mode. */
  background: var(--p-status-busy-background);
  color: var(--p-status-busy-color);
  font-size: var(--rf-font-size-sm);
}

.file-only-note__icon {
  flex: none;
}

.file-only-note__text {
  min-width: 0;
}

/* One line on a phone: the sources have the other files. */
:root[data-layout='phone'] .file-only-note {
  padding-inline: var(--rf-space-3);
}

:root[data-layout='phone'] .file-only-note__others {
  display: none;
}

.file-only-note__text strong {
  font-weight: var(--rf-font-weight-medium);
}
</style>
