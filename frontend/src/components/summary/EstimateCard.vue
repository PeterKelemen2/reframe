<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import Card from '@/components/base/Card.vue'
import KeyValue from '@/components/base/KeyValue.vue'
import { useRange } from '@/components/range/useRange'
import { formatDuration } from '@/components/shell/format'
import { useEditorStore } from '@/stores/editor'
import { useSystemStore } from '@/stores/system'

import { type Estimate, estimateSize } from './estimate'
import { formatBytes } from './format'
import { useJobSource } from './useJobSource'

const { t, n } = useI18n()
const editor = useEditorStore()
const system = useSystemStore()
const { source } = useJobSource()
const range = useRange()

const estimate = computed<Estimate | null>(() => {
  const job = editor.job
  if (job === null) return null
  if (job.video?.rate_control?.mode !== 'bitrate' && !job.video?.passthrough) {
    return { kind: 'quality' }
  }
  if (source.value === null) return { kind: 'unknown', reason: 'duration' }
  // In a group the file's range is its override, which the shown job may leave out.
  return estimateSize({ ...job, range: range.range.value }, source.value, system.definitions)
})

const size = computed<string | null>(() => {
  const current = estimate.value
  if (current === null) return null
  switch (current.kind) {
    case 'size':
      return t('summary.estimate.about', { size: formatBytes(current.bytes, t, n) })
    case 'quality':
      return t('summary.estimate.dependsOnContent')
    default:
      return current.reason === 'video'
        ? t('summary.estimate.noVideoBitrate')
        : t('summary.estimate.noDuration')
  }
})
</script>

<template>
  <Card
    class="summary-card summary-estimate"
    :title="t('summary.estimate.title')"
    data-card="estimate"
  >
    <div v-if="estimate" class="summary-estimate__body">
      <dl class="rf-kv-list">
        <KeyValue :label="t('summary.estimate.size')" :mono="estimate.kind === 'size'">
          <span data-field="size">{{ size }}</span>
        </KeyValue>
        <KeyValue :label="t('summary.estimate.rangeLabel')">
          <span data-field="range">{{
            range.length.value === null
              ? range.label.value
              : t('summary.estimate.range', {
                  range: range.label.value,
                  length: range.length.value,
                })
          }}</span>
        </KeyValue>
      </dl>
      <template v-if="estimate.kind === 'size'">
        <p class="summary-card__note" data-field="basis">
          {{
            t('summary.estimate.basis', {
              video: n(Math.round(estimate.videoKbps)),
              audio: n(Math.round(estimate.audioKbps)),
              duration: formatDuration(estimate.seconds),
            })
          }}
        </p>
        <p v-if="estimate.unknownTracks > 0" class="summary-card__note" data-field="unknown">
          {{ t('summary.estimate.unknownTracks', estimate.unknownTracks) }}
        </p>
      </template>
      <p v-else-if="estimate.kind === 'quality'" class="summary-card__note">
        {{ t('summary.estimate.qualityHint') }}
      </p>
    </div>
  </Card>
</template>

<style scoped>
.summary-estimate__body {
  display: grid;
  gap: var(--rf-space-3);
}
</style>
