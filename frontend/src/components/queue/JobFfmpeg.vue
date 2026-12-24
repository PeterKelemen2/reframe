<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { QueueJob } from '@/api/types'

/** The FFmpeg that made a job's file, for a job that has started. */
const props = defineProps<{ job: QueueJob }>()

const { t } = useI18n()

const plan = computed(() => {
  const { plan: planned, started_at } = props.job
  // A retried job keeps the last run's plan until it starts; a retry clears `started_at`.
  // A metadata edit's file is not written by FFmpeg.
  return started_at && planned && planned.job_type !== 'metadata_edit' ? planned : null
})
const version = computed(() => plan.value?.ffmpeg_version ?? null)
/** The installed build's id, when it says more than the version does. */
const build = computed(() => {
  const id = plan.value?.ffmpeg_build_id ?? null
  return id === version.value ? null : id
})
</script>

<template>
  <p v-if="version" class="job-ffmpeg" data-field="ffmpeg">
    <span dir="ltr">{{ t('queue.ffmpeg.version', { version }) }}</span>
    <i18n-t v-if="build" keypath="queue.ffmpeg.build" tag="span" data-field="ffmpeg-build">
      <template #id>
        <code class="job-ffmpeg__id" dir="ltr">{{ build }}</code>
      </template>
    </i18n-t>
  </p>
</template>

<style scoped>
.job-ffmpeg {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--rf-space-3);
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  overflow-wrap: anywhere;
}

.job-ffmpeg__id {
  font-family: var(--rf-font-mono);
  user-select: all;
}
</style>
