<script setup lang="ts">
import ProgressBar from 'primevue/progressbar'

import type { TaskInfo } from '@/api/types'

defineProps<{
  task: TaskInfo | null
  /** Names the bar, and is the text until the task has a message. */
  label: string
}>()
</script>

<template>
  <div class="tool-task-progress" role="status" data-field="progress">
    <span>{{ task?.message || label }}</span>
    <ProgressBar
      :value="task?.progress ?? undefined"
      :mode="typeof task?.progress === 'number' ? 'determinate' : 'indeterminate'"
      :pt="{ root: { 'aria-label': label } }"
    />
  </div>
</template>

<style scoped>
.tool-task-progress {
  display: grid;
  gap: var(--rf-space-1);
  overflow-wrap: anywhere;
}
</style>
