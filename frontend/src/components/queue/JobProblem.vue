<script setup lang="ts">
import { computed } from 'vue'

import type { QueueJob } from '@/api/types'
import { SEVERITY_ICON, useSeverityLabel } from '@/components/base/severity'

import EncoderFixes from './EncoderFixes.vue'
import { encoderUnavailable } from './format'

/** Why a job failed: its error, its issues, and the fixes of an unavailable encoder. */
const props = defineProps<{ job: QueueJob }>()
const emit = defineEmits<{ choose: [path: string] }>()

const severityLabel = useSeverityLabel()

/** The issues without the ones that the error already quotes. */
const issues = computed(() => {
  const error = props.job.error ?? ''
  return (props.job.issues ?? []).filter((issue) => !error.includes(issue.message))
})
const unavailable = computed(() => encoderUnavailable(props.job))
</script>

<template>
  <div class="job-problem" data-field="problem" :data-problem-of="job.id">
    <p v-if="job.error" class="job-problem__error" data-field="error">
      <component :is="SEVERITY_ICON.error" :size="16" aria-hidden="true" />
      <span>{{ job.error }}</span>
    </p>
    <ul v-if="issues.length > 0" class="job-problem__issues">
      <li
        v-for="(issue, index) in issues"
        :key="`${issue.code}:${index}`"
        :class="`job-problem__issue--${issue.severity}`"
        :data-severity="issue.severity"
      >
        <component :is="SEVERITY_ICON[issue.severity]" :size="16" aria-hidden="true" />
        <span class="rf-sr-only">{{ severityLabel(issue.severity) }}: </span>
        <span>{{ issue.message }}</span>
      </li>
    </ul>
    <EncoderFixes
      v-if="unavailable"
      :job="job"
      :issue="unavailable"
      @choose="(path: string) => emit('choose', path)"
    />
  </div>
</template>

<style scoped>
.job-problem {
  display: grid;
  overflow-wrap: anywhere;
  gap: var(--rf-space-2);
}

.job-problem__error,
.job-problem__issues li {
  display: flex;
  align-items: flex-start;
  gap: var(--rf-space-2);
  margin: 0;
}

.job-problem__error svg,
.job-problem__issues svg {
  flex: none;
  margin-top: 0.15em;
}

.job-problem__error,
.job-problem__issue--error {
  color: var(--p-status-error-color);
}

.job-problem__issue--warning {
  color: var(--p-status-warn-color);
}

.job-problem__issues {
  display: grid;
  gap: var(--rf-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
