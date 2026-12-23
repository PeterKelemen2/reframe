<script setup lang="ts">
import { ListVideo, TriangleAlert } from '@lucide/vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { useSeverityLabel } from '@/components/base/severity'
import { formatList } from '@/components/shell/format'
import { useQueueGroup } from '@/composables/useQueueGroup'

/**
 * *Add group to queue* with files that have errors, or whose tracks differ from the shown file's:
 * what their outputs get, then queue the others (or all), check the group, or not.
 */
const { t, locale } = useI18n()
const severityLabel = useSeverityLabel()
const warningLabel = computed(() => severityLabel('warning'))
const { question, answer } = useQueueGroup()

const title = computed(() => {
  const asked = question.value
  if (asked === null || asked.failed.length > 0) return t('matrix.queue.dialog.title')
  const key = asked.episodes
    ? 'matrix.queue.dialog.titleDiffers'
    : 'matrix.queue.dialog.titleDiffersFiles'
  return t(key, { label: asked.shown })
})

const differsText = computed(() => {
  const asked = question.value
  if (asked === null) return ''
  const key = asked.episodes ? 'matrix.queue.dialog.differs' : 'matrix.queue.dialog.differsFiles'
  return t(key, { n: asked.differing.length, label: asked.shown }, asked.differing.length)
})

const sharedText = computed(() => {
  const asked = question.value
  if (asked === null) return ''
  const most = asked.shared.some((line) => line.without.length > 0)
  const key = `matrix.queue.dialog.${most ? 'sharedMost' : 'shared'}${asked.episodes ? '' : 'Files'}`
  return t(key, { n: asked.valid }, asked.valid)
})

function withoutText(labels: string[]): string {
  return labels.length === 0
    ? ''
    : t('matrix.shared.without', { files: formatList(labels, locale.value) })
}

const duplicatesText = computed(() => {
  const asked = question.value
  if (asked === null) return ''
  const key = asked.episodes
    ? 'matrix.queue.dialog.duplicates'
    : 'matrix.queue.dialog.duplicatesFiles'
  return t(key, { n: asked.duplicates }, asked.duplicates)
})

/** Queueing is the answer the dialog leads to, unless nothing can be queued. */
const canQueue = computed(() => question.value !== null && question.value.valid > 0)
</script>

<template>
  <Dialog
    :visible="question !== null"
    modal
    :header="title"
    class="queue-group-dialog"
    :style="{ width: 'min(36rem, calc(100vw - 2rem))' }"
    :draggable="false"
    @update:visible="answer('cancel')"
  >
    <template v-if="question !== null">
      <template v-if="question.failed.length > 0">
        <p class="queue-group-dialog__text">
          {{ t('matrix.queue.dialog.text', question.failed.length) }}
        </p>
        <ul class="queue-group-dialog__files" data-role="failed">
          <li v-for="file in question.failed" :key="file.label" :data-source="file.sourceId">
            <strong dir="ltr">{{ file.label }}</strong>{{ ' ' }}
            <span class="queue-group-dialog__error">{{ file.message }}</span>
          </li>
        </ul>
      </template>
      <template v-if="question.differing.length > 0">
        <p class="queue-group-dialog__text">{{ differsText }}</p>
        <ul class="queue-group-dialog__files" data-role="differing">
          <li v-for="file in question.differing" :key="file.label" :data-source="file.sourceId">
            <strong dir="ltr"
              ><TriangleAlert :size="16" aria-hidden="true" />{{ file.label }}</strong
            >
            <!-- The spaces keep the label and the lines apart in the text a reader hears. -->
            <span v-for="(line, index) in file.lines" :key="index">{{ ' ' }}{{ line }}</span>
          </li>
        </ul>
      </template>
      <template v-if="question.shared.length > 0">
        <p class="queue-group-dialog__text" data-role="shared-title">{{ sharedText }}</p>
        <ul class="queue-group-dialog__shared" data-role="shared">
          <li v-for="line in question.shared" :key="line.message">
            <TriangleAlert :size="16" aria-hidden="true" />
            <span
              ><span class="rf-sr-only">{{ warningLabel }}: </span>{{ line.message
              }}<template v-if="line.without.length > 0"
                >{{ ' '
                }}<span class="queue-group-dialog__without" data-role="without">{{
                  withoutText(line.without)
                }}</span></template
              ></span
            >
          </li>
        </ul>
      </template>
      <p v-if="question.duplicates > 0" class="queue-group-dialog__note" data-role="duplicates">
        <ListVideo :size="16" aria-hidden="true" />
        <span>{{ duplicatesText }}</span>
      </p>
      <p v-if="question.stale > 0" class="queue-group-dialog__note" data-role="stale">
        {{ t('matrix.queue.dialog.stale', question.stale) }}
      </p>
    </template>
    <template #footer>
      <Button
        :label="t('matrix.queue.dialog.cancel')"
        severity="secondary"
        text
        data-role="cancel"
        @click="answer('cancel')"
      />
      <Button
        :label="t('matrix.queue.dialog.matrix')"
        :autofocus="!canQueue"
        severity="secondary"
        outlined
        data-role="matrix"
        @click="answer('matrix')"
      />
      <Button
        v-if="question !== null && question.differing.length > 0 && question.matching > 0"
        :label="t('matrix.queue.dialog.matching', { n: question.matching, label: question.shown })"
        severity="secondary"
        outlined
        data-role="matching"
        @click="answer('matching')"
      />
      <Button
        :label="
          question !== null && question.failed.length === 0
            ? t('matrix.queue.dialog.all')
            : t('matrix.queue.dialog.valid')
        "
        :disabled="!canQueue"
        :autofocus="canQueue"
        data-role="valid"
        @click="answer('valid')"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.queue-group-dialog__text {
  margin: 0 0 var(--rf-space-3);
}

.queue-group-dialog__note {
  display: flex;
  align-items: flex-start;
  gap: var(--rf-space-2);
  margin: var(--rf-space-4) 0 0;
}

.queue-group-dialog__note svg {
  flex: none;
  margin-top: 0.125rem;
  color: var(--rf-color-text-muted);
}

.queue-group-dialog__files + .queue-group-dialog__text,
.queue-group-dialog__shared + .queue-group-dialog__text {
  margin-top: var(--rf-space-4);
}

.queue-group-dialog__shared {
  display: grid;
  gap: var(--rf-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--rf-font-size-sm);
}

.queue-group-dialog__shared li {
  display: flex;
  align-items: flex-start;
  gap: var(--rf-space-2);
}

.queue-group-dialog__shared svg {
  flex: none;
  margin-top: 0.0625rem;
  color: var(--p-status-warn-color);
}

.queue-group-dialog__without {
  color: var(--rf-color-text-muted);
}

.queue-group-dialog__files {
  display: grid;
  gap: var(--rf-space-2);
  max-height: 40dvh;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.queue-group-dialog__files li {
  display: grid;
  gap: var(--rf-space-1);
}

.queue-group-dialog__files strong {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
}

.queue-group-dialog__files strong svg {
  color: var(--p-status-warn-color);
}

.queue-group-dialog__files span {
  font-size: var(--rf-font-size-sm);
}

.queue-group-dialog__files .queue-group-dialog__error {
  color: var(--p-status-error-color);
}

/* One scroll on a phone: the dialog's content, not the list inside it. */
:root[data-layout='phone'] .queue-group-dialog__files {
  max-height: none;
}
</style>
