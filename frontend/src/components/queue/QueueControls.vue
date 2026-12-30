<script setup lang="ts">
import { Ban, Pause, Play, Square, StepForward } from '@lucide/vue'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import { vTooltip } from '@/components/base/tooltip'
import type { StatusTone } from '@/components/base/types'
import StatusDot from '@/components/base/StatusDot.vue'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { useQueueStore } from '@/stores/queue'

import { useQueueConfirm } from './confirm'
import { runState } from './format'

/** The run state in words and the global controls: start, stop, pause, resume, cancel all. */
const { t } = useI18n()
const queue = useQueueStore()
const { ask } = useQueueConfirm()

const state = computed(() => runState(queue.processing, queue.only, queue.jobs))
const busy = ref(false)

function describe(mode: 'all' | 'only' | 'stopped', onlyCount: number, held: number): string {
  if (mode === 'only') return t('queue.run.only', { n: onlyCount })
  if (mode === 'stopped') {
    return held > 0 ? t('queue.run.stoppedWaiting', held) : t('queue.run.stopped')
  }
  const waiting = queue.counts.waiting
  return waiting > 0 ? t('queue.run.all', waiting) : t('queue.run.allIdle')
}

const stateText = computed(() =>
  describe(state.value.mode, state.value.onlyCount, state.value.held),
)
const stateTone = computed<StatusTone>(() => (state.value.mode === 'stopped' ? 'off' : 'busy'))

/** A Start with jobs to take, or one that widens another front end's run to every job. */
const canStart = computed(
  () => state.value.mode === 'only' || (state.value.mode === 'stopped' && queue.counts.waiting > 0),
)
const open = computed(() => queue.counts.waiting + queue.counts.running + queue.counts.paused)

async function run(action: () => Promise<unknown>): Promise<void> {
  busy.value = true
  try {
    await action()
  } catch (error) {
    // The API client has shown the problem as a toast.
    if (!(error instanceof ApiError)) throw error
  } finally {
    busy.value = false
  }
}

function cancelAll(): void {
  ask({
    header: t('queue.cancelAll.title'),
    message: t('queue.cancelAll.message', open.value),
    acceptLabel: t('queue.cancelAll.accept'),
    rejectLabel: t('queue.cancelAll.reject'),
    accept: () => void run(() => queue.cancelAll()),
  })
}
</script>

<template>
  <div class="queue-controls">
    <p class="queue-controls__state" data-field="run-state" :data-mode="state.mode">
      <StatusDot :tone="stateTone" :label="stateText" show-label />
    </p>
    <div class="queue-controls__buttons" role="group" :aria-label="t('queue.controls.label')">
      <FocusSafeButton
        v-tooltip.bottom="state.mode === 'only' ? t('queue.controls.startAllHelp') : undefined"
        size="small"
        data-action="start"
        :label="state.mode === 'only' ? t('queue.controls.startAll') : t('queue.controls.start')"
        :disabled="!canStart || busy"
        @click="run(() => queue.start())"
      >
        <template #icon><Play :size="16" aria-hidden="true" /></template>
      </FocusSafeButton>
      <FocusSafeButton
        v-tooltip.bottom="t('queue.controls.stopHelp')"
        size="small"
        severity="secondary"
        outlined
        data-action="stop"
        :label="t('queue.controls.stop')"
        :disabled="!queue.processing || busy"
        @click="run(() => queue.stop())"
      >
        <template #icon><Square :size="16" aria-hidden="true" /></template>
      </FocusSafeButton>
      <FocusSafeButton
        size="small"
        severity="secondary"
        outlined
        data-action="pause-all"
        :label="t('queue.controls.pauseAll')"
        :disabled="queue.counts.running === 0 || busy"
        @click="run(() => queue.pauseAll())"
      >
        <template #icon><Pause :size="16" aria-hidden="true" /></template>
      </FocusSafeButton>
      <FocusSafeButton
        size="small"
        severity="secondary"
        outlined
        data-action="resume-all"
        :label="t('queue.controls.resumeAll')"
        :disabled="queue.counts.paused === 0 || busy"
        @click="run(() => queue.resumeAll())"
      >
        <template #icon><StepForward :size="16" aria-hidden="true" /></template>
      </FocusSafeButton>
      <FocusSafeButton
        size="small"
        severity="danger"
        outlined
        data-action="cancel-all"
        :label="t('queue.controls.cancelAll')"
        :disabled="open === 0 || busy"
        @click="cancelAll"
      >
        <template #icon><Ban :size="16" aria-hidden="true" /></template>
      </FocusSafeButton>
    </div>
  </div>
</template>

<style scoped>
.queue-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-3) var(--rf-space-4);
}

.queue-controls__state {
  margin: 0;
  font-size: var(--rf-font-size-sm);
}

.queue-controls__buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

/* In a narrow view its header places the state and the buttons by these names. */
@container queue (width < 62rem) {
  .queue-controls {
    display: contents;
  }

  .queue-controls__state {
    grid-area: state;
  }

  /* One bar with a part for each button, so that all five fit one row. */
  .queue-controls__buttons {
    grid-area: controls;
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 0;
    border: 1px solid var(--rf-color-border);
    border-radius: var(--rf-radius-lg);
    background: var(--rf-color-surface);
  }

  .queue-controls__buttons > * {
    flex-direction: column;
    gap: 0.125rem;
    min-height: max(2.75rem, var(--rf-touch-target));
    padding: 0.25rem 0;
    border-color: transparent;
    border-radius: calc(var(--rf-radius-lg) - 1px);
    font-size: var(--rf-font-size-xs);
    line-height: var(--rf-line-height-tight);
  }
}
</style>
