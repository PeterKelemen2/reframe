<script setup lang="ts">
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { computed, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { focusFirstIn, focusLost } from '@/components/shell/focus'
import { type ScopeChoice, type ScopeQuestion, useEditorStore } from '@/stores/editor'

/** Where the shown file's edits go when the group's scope changes (`editor.scopeQuestion`). */
const { t } = useI18n()
const editor = useEditorStore()
const textId = useId()

// The text stays while the dialog leaves, after the question is answered.
const shown = ref<ScopeQuestion | null>(null)
watch(
  () => editor.scopeQuestion,
  (question) => {
    if (question !== null) shown.value = question
  },
  { immediate: true },
)

const visible = computed({
  get: () => editor.scopeQuestion !== null,
  // Escape and the close button mean Cancel: the scope stays.
  set: (open) => {
    if (!open) editor.answerScope(null)
  },
})

const label = computed(() => shown.value?.label ?? '')

const situation = computed(() => {
  switch (shown.value?.from) {
    case 'job':
      return t('group.scopeChange.fromJob', { label: label.value })
    case 'file':
      return t('group.scopeChange.fromFile', { label: label.value })
    default:
      return t('group.scopeChange.fromGroup')
  }
})

function answer(choice: ScopeChoice | null): void {
  editor.answerScope(choice)
}

// The control that asked may be gone with the old scope (*Close group*, *Edit group*).
function afterHide(): void {
  if (focusLost()) focusFirstIn(document.querySelector<HTMLElement>('.workspace__editor'))
}
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    class="scope-change"
    :header="t('group.scopeChange.title', { label })"
    :style="{ width: 'min(34rem, calc(100vw - 2rem))' }"
    data-dialog="scope-change"
    :pt="{ root: { 'aria-describedby': textId } }"
    @after-hide="afterHide"
  >
    <div :id="textId" class="scope-change__body">
      <p class="scope-change__text" data-field="situation">
        {{ situation }}
      </p>
      <p v-if="shown && !shown.canKeep" class="scope-change__note" data-field="keep-not">
        {{ t('group.scopeChange.keepNot', { label }) }}
      </p>
      <p class="scope-change__note">
        {{ t('group.scopeChange.undo', { key: t('shell.keys.undo') }) }}
      </p>
    </div>
    <template #footer>
      <Button
        class="scope-change__cancel"
        severity="secondary"
        text
        :label="t('group.scopeChange.cancel')"
        data-choice="cancel"
        @click="answer(null)"
      />
      <Button
        severity="secondary"
        outlined
        :label="t('group.scopeChange.discard')"
        data-choice="discard"
        @click="answer('discard')"
      />
      <Button
        severity="secondary"
        outlined
        :label="t('group.scopeChange.keep', { label })"
        :disabled="!shown?.canKeep"
        data-choice="file"
        @click="answer('file')"
      />
      <Button
        :label="t('group.scopeChange.apply')"
        autofocus
        data-choice="group"
        @click="answer('group')"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.scope-change__body {
  display: grid;
  gap: var(--rf-space-2);
}

.scope-change__text,
.scope-change__note {
  margin: 0;
  text-wrap: pretty;
}

.scope-change__note {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}
</style>

<style>
/* A long file name in *Keep for … only* wraps the buttons instead of widening the dialog. */
.scope-change .p-dialog-footer {
  flex-wrap: wrap;
}

.scope-change .scope-change__cancel {
  margin-inline-end: auto;
}

:root[data-layout='phone'] .scope-change .scope-change__cancel {
  margin-inline-end: 0;
}
</style>
