<script setup lang="ts">
import ProgressBar from 'primevue/progressbar'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { TaskInfo } from '@/api/types'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { taskEnded, useTasksStore } from '@/stores/tasks'

/** A running install or switch of FFmpeg. An install can be cancelled: it changes nothing then. */
const props = defineProps<{
  task: TaskInfo | null
  /** Names the bar, and is the text until the task has a message. */
  label: string
}>()

const { n, t } = useI18n()
const tasks = useTasksStore()

const percent = computed(() => {
  const progress = props.task?.progress
  return typeof progress === 'number' ? Number(progress.toFixed(2)) : undefined
})

const percentText = computed(() =>
  n((percent.value ?? 0) / 100, {
    style: 'percent',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }),
)

/** The task that was asked to end; it can take a moment to clean up. */
const cancelled = ref<string | null>(null)
const cancelling = computed(() => props.task !== null && cancelled.value === props.task.id)
const canCancel = computed(
  () => props.task !== null && props.task.kind === 'tools_fetch' && !taskEnded(props.task),
)

async function cancel(): Promise<void> {
  const id = props.task?.id
  if (id === undefined || cancelling.value) return
  cancelled.value = id
  try {
    await tasks.cancel(id)
  } catch (error) {
    // The API client has shown it as a toast.
    if (!(error instanceof ApiError)) throw error
    cancelled.value = null
  }
}
</script>

<template>
  <div class="tool-task-progress" data-field="progress">
    <div class="tool-task-progress__state" role="status">
      <span>{{ cancelling ? t('settings.tools.cancelling') : task?.message || label }}</span>
      <ProgressBar
        :value="percent"
        :mode="percent === undefined ? 'indeterminate' : 'determinate'"
        :pt="{ root: { 'aria-label': label } }"
      >
        {{ percentText }}
      </ProgressBar>
    </div>
    <FocusSafeButton
      v-if="canCancel"
      :label="t('settings.tools.cancel')"
      :aria-label="t('settings.tools.cancelInstall')"
      severity="secondary"
      outlined
      size="small"
      :disabled="cancelling"
      data-action="cancel-install"
      @click="cancel"
    />
  </div>
</template>

<style scoped>
.tool-task-progress {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2) var(--rf-space-3);
  align-items: end;
}

.tool-task-progress__state {
  display: grid;
  flex: 1 1 16rem;
  gap: var(--rf-space-1);
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
