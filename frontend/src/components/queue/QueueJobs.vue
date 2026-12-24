<script setup lang="ts">
import { ListVideo } from '@lucide/vue'
import { useElementSize } from '@vueuse/core'
import { ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'

import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { useQueueStore } from '@/stores/queue'

import QueueCards from './QueueCards.vue'
import QueueTable from './QueueTable.vue'
import { useJobActions, useJobRows } from './useJobActions'
import { useJobFocus } from './useJobFocus'

/** The queue's jobs: a table, or a card for each job where the table does not fit. */
const emit = defineEmits<{ openLog: [jobId: string, opener: HTMLElement] }>()

/** The table's least width in px: a window of 1100 px still has the table. */
const TABLE_WIDTH = 960
/** Below it the table has no columns of their own for the figures of a running job. */
const WIDE_TABLE_WIDTH = 1240

const { t } = useI18n()
const queue = useQueueStore()
const root = useTemplateRef<HTMLElement>('root')

const { width } = useElementSize(root)
const cards = ref(usePhoneLayout().value)
const narrow = ref(false)
watch(width, (now) => {
  // 0: not on screen, or not measured yet.
  if (now === 0) return
  cards.value = now < TABLE_WIDTH
  narrow.value = now < WIDE_TABLE_WIDTH
})

const rows = useJobRows()
const focus = useJobFocus(root, [rows, cards])
const { editing, act, edit, move, reorder } = useJobActions(focus, (jobId, opener) =>
  emit('openLog', jobId, opener),
)

defineExpose({
  /** Focuses the job's *Log* button; `false` when the job is gone. */
  focusLog: (jobId: string) => focus.focusButton(jobId, ['log']),
})
</script>

<template>
  <div ref="root" class="queue-jobs">
    <div v-if="queue.loaded && rows.length === 0" class="queue-jobs__empty" data-state="empty">
      <ListVideo :size="40" aria-hidden="true" />
      <h2 class="queue-jobs__empty-title">{{ t('queue.empty.title') }}</h2>
      <p class="queue-jobs__empty-text">{{ t('queue.empty.text') }}</p>
      <RouterLink :to="{ name: 'workspace' }" class="queue-jobs__empty-link">
        {{ t('queue.empty.link') }}
      </RouterLink>
    </div>
    <QueueCards
      v-else-if="cards"
      :rows="rows"
      :editing="editing"
      @act="act"
      @move="move"
      @choose="edit"
      @menu-open="(jobId) => focus.hold(jobId, 'more')"
      @menu-close="focus.release"
    />
    <QueueTable
      v-else
      :rows="rows"
      :narrow="narrow"
      :editing="editing"
      @act="act"
      @move="move"
      @reorder="reorder"
      @choose="edit"
    />
  </div>
</template>

<style scoped>
.queue-jobs {
  min-width: 0;
}

.queue-jobs__empty {
  display: grid;
  justify-items: center;
  gap: var(--rf-space-3);
  padding: var(--rf-space-6) var(--rf-space-4);
  color: var(--rf-color-text-muted);
  text-align: center;
}

.queue-jobs__empty-title {
  margin: 0;
  color: var(--rf-color-text);
  font-size: var(--rf-text-heading);
}

.queue-jobs__empty-text {
  margin: 0;
}

.queue-jobs__empty-link {
  color: var(--rf-color-primary);
  font-weight: var(--rf-font-weight-medium);
}
</style>
