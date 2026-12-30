<script setup lang="ts">
import { nextTick, ref, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

import JobLog from '@/components/queue/JobLog.vue'
import QueueConfirm from '@/components/queue/QueueConfirm.vue'
import QueueControls from '@/components/queue/QueueControls.vue'
import QueueJobs from '@/components/queue/QueueJobs.vue'
import WhenDoneSelect from '@/components/queue/WhenDoneSelect.vue'
import { focusView } from '@/components/shell/focus'
import { useStages } from '@/composables/useStages'
import { useSettingsStore } from '@/stores/settings'

const { t } = useI18n()
const settings = useSettingsStore()

const { shown } = useStages(() => 1)

const logJob = ref<string | null>(null)
const jobs = useTemplateRef<InstanceType<typeof QueueJobs>>('jobs')
let opener: HTMLElement | null = null

function openLog(jobId: string, from: HTMLElement): void {
  opener = from
  logJob.value = jobId
}

async function closeLog(): Promise<void> {
  const jobId = logJob.value
  logJob.value = null
  await nextTick()
  // The button can be gone: the queue shows cards instead of the table, or the job was removed.
  if (opener?.isConnected) opener.focus()
  else if (jobId !== null && jobs.value?.focusLog(jobId) === false) focusView()
  opener = null
}
</script>

<template>
  <main class="queue-view" data-view="queue">
    <header class="queue-view__header">
      <h1 class="queue-view__title">{{ t('app.views.queue') }}</h1>
      <QueueControls />
      <!-- The value is a setting: until the settings are read it is not known. -->
      <WhenDoneSelect v-if="settings.loaded" class="queue-view__when-done" />
    </header>
    <div class="queue-view__body">
      <QueueJobs v-if="shown > 0" ref="jobs" @open-log="openLog" />
    </div>
    <QueueConfirm />
    <JobLog :job-id="logJob" @close="closeLog" />
  </main>
</template>

<style scoped>
.queue-view {
  display: flex;
  flex-direction: column;
  min-width: 0;
  container: queue / inline-size;
}

.queue-view__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-3) var(--rf-space-5);
  padding: var(--rf-space-4);
}

.queue-view__title {
  margin: 0;
  font-size: var(--rf-text-title);
  line-height: var(--rf-line-height-tight);
}

.queue-view__when-done {
  margin-inline-start: auto;
}

/* Where the jobs are cards (`QueueJobs`), the header is compact too. */
@container queue (width < 62rem) {
  .queue-view__header {
    display: grid;
    grid-template:
      'title state' auto
      'controls controls' auto
      'when when' auto / auto minmax(0, 1fr);
    gap: var(--rf-space-2) var(--rf-space-3);
    padding-block: var(--rf-space-2) var(--rf-space-3);
  }

  .queue-view__title {
    grid-area: title;
  }

  .queue-view__when-done {
    grid-area: when;
    margin-inline-start: 0;
  }
}

@container queue (40rem <= width < 62rem) {
  .queue-view__header {
    grid-template:
      'title state state' auto
      'controls controls when' auto / auto minmax(0, 1fr) auto;
  }
}

.queue-view__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 var(--rf-space-4) var(--rf-space-4);
}

/* A phone has no height for a header that stays: the view is the one scroller. Positioned, so
   that screen-reader-only text stays in the scrolled box. */
:root[data-layout='phone'] .queue-view {
  position: relative;
  overflow-y: auto;
}

:root[data-layout='phone'] .queue-view__body {
  flex: none;
  overflow: visible;
}
</style>
