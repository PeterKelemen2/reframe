<script setup lang="ts">
import { FilePenLine } from '@lucide/vue'
import ProgressBar from 'primevue/progressbar'
import { useI18n } from 'vue-i18n'

import type { QueueJob } from '@/api/types'
import { vTooltip } from '@/components/base/tooltip'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { fileName } from '@/components/shell/format'

import { type JobAction, jobStateLabel, outputPath, sourceName, STATE_TONE } from './format'
import JobFfmpeg from './JobFfmpeg.vue'
import JobMenu from './JobMenu.vue'
import JobProblem from './JobProblem.vue'
import JobStateMark from './JobStateMark.vue'
import type { JobRow } from './useJobActions'
import { ACTION_ICON, MENU_ACTIONS, useJobText } from './useJobText'

/** The queue's jobs as cards, where the table has no room (`QueueJobs`). */
defineProps<{
  rows: JobRow[]
  /** The job being loaded into the editor. */
  editing: string | null
}>()
const emit = defineEmits<{
  act: [action: JobAction, job: QueueJob, button: HTMLElement]
  move: [row: JobRow, way: 'up' | 'down']
  /** Open the job in the workspace at the field `path`. */
  choose: [job: QueueJob, path: string]
  /** The job's menu took the focus from its button, or gives it back. */
  menuOpen: [jobId: string]
  menuClose: [jobId: string]
}>()

const { t } = useI18n()
const { actionLabel, actionTip, encoderName, inPlaceText } = useJobText()

function mainActions(row: JobRow): JobAction[] {
  return row.actions.filter((action) => !MENU_ACTIONS.has(action))
}

/** The card itself says which job a Start is about, so the short word is enough. */
function buttonText(action: JobAction): string {
  return action === 'start' ? t('queue.actionTips.startShort') : actionTip(action)
}

/** The live values that the job has, with the table's column names. */
function figures(row: JobRow): { field: string; label: string; value: string }[] {
  const { fps, speed, eta, size } = row.live
  return [
    { field: 'fps', label: t('queue.columns.fps'), value: fps },
    { field: 'speed', label: t('queue.columns.speed'), value: speed },
    { field: 'eta', label: t('queue.columns.eta'), value: eta },
    { field: 'size', label: t('queue.columns.size'), value: size },
  ].flatMap((found) => (found.value === null ? [] : [{ ...found, value: found.value }]))
}
</script>

<template>
  <ul class="queue-cards" :aria-label="t('queue.table.label')">
    <li
      v-for="row in rows"
      :key="row.job.id"
      class="queue-card"
      :data-job="row.job.id"
      :data-state="row.job.state"
    >
      <JobStateMark
        class="queue-card__state"
        :state="row.job.state"
        :tone="STATE_TONE[row.job.state]"
        :label="jobStateLabel(row.job, t)"
      />
      <div class="queue-card__job">
        <h2
          v-tooltip.top="row.job.settings.source.path"
          class="queue-card__identity"
          data-field="source"
        >
          {{ row.identity }}
        </h2>
        <template v-if="row.job.settings.output?.edit_in_place">
          <p class="queue-card__in-place" data-field="output" data-in-place>
            <FilePenLine :size="14" aria-hidden="true" />
            {{ t('queue.table.inPlace') }}
          </p>
          <p class="queue-card__note">{{ inPlaceText(row.job) }}</p>
        </template>
        <p
          v-else-if="outputPath(row.job)"
          v-tooltip.top="outputPath(row.job)"
          class="queue-card__file rf-mono"
          data-field="output"
          dir="ltr"
        >
          {{ fileName(outputPath(row.job) ?? '') }}
        </p>
        <JobFfmpeg :job="row.job" />
      </div>
      <p class="queue-card__preset">
        <span data-field="preset">{{ row.job.settings.preset_name ?? '—' }}</span>
        <span v-if="encoderName(row.job)" data-field="encoder">{{ encoderName(row.job) }}</span>
      </p>
      <div v-if="row.live.percent !== null" class="queue-card__progress">
        <ProgressBar
          :value="row.live.percent"
          :show-value="false"
          class="queue-card__bar"
          :pt="{ root: { 'aria-label': t('queue.columns.progress') } }"
        />
        <span class="rf-mono" data-field="percent">{{ row.live.percentText }}</span>
        <span v-if="row.live.step" class="queue-card__step" data-field="step">
          {{ row.live.step }}
        </span>
      </div>
      <dl v-if="figures(row).length > 0" class="queue-card__figures">
        <div v-for="figure in figures(row)" :key="figure.field">
          <dt>{{ figure.label }}</dt>
          <dd class="rf-mono">
            <span :data-field="figure.field">{{ figure.value }}</span>
            <template v-if="figure.field === 'size' && row.live.share">
              {{ ' ' }}
              <span class="queue-card__share" data-field="share">{{ row.live.share }}</span>
            </template>
          </dd>
        </div>
      </dl>
      <JobProblem
        v-if="row.problem"
        class="queue-card__problem"
        :job="row.job"
        @choose="(path: string) => emit('choose', row.job, path)"
      />
      <div class="queue-card__actions">
        <FocusSafeButton
          v-for="action in mainActions(row)"
          :key="action"
          class="queue-card__action"
          size="small"
          severity="secondary"
          outlined
          :data-action="action"
          :label="buttonText(action)"
          :aria-label="actionLabel(action, sourceName(row.job))"
          @click="emit('act', action, row.job, $event.currentTarget as HTMLElement)"
        >
          <template #icon>
            <component :is="ACTION_ICON[action]" :size="16" aria-hidden="true" />
          </template>
        </FocusSafeButton>
        <JobMenu
          class="queue-card__more"
          :row="row"
          :editing="editing"
          @act="(action, button) => emit('act', action, row.job, button)"
          @move="(way) => emit('move', row, way)"
          @open="emit('menuOpen', row.job.id)"
          @close="emit('menuClose', row.job.id)"
        />
      </div>
    </li>
  </ul>
</template>

<style scoped>
.queue-cards {
  display: grid;
  gap: var(--rf-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.queue-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-items: start;
  gap: var(--rf-space-2);
  padding: var(--rf-space-3);
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-lg);
  background: var(--rf-color-surface);
  container-type: inline-size;
}

.queue-card > :not(.queue-card__state) {
  width: 100%;
}

.queue-card__state {
  font-size: var(--rf-font-size-sm);
}

.queue-card__identity {
  margin: 0;
  font-size: var(--rf-text-subheading);
  font-weight: var(--rf-font-weight-medium);
  overflow-wrap: anywhere;
}

.queue-card p,
.queue-card__figures {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  overflow-wrap: anywhere;
}

.queue-card__in-place {
  display: flex;
  align-items: center;
  gap: var(--rf-space-1);
}

.queue-card__in-place svg {
  flex: none;
}

.queue-card__preset {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--rf-space-3);
}

.queue-card__preset [data-field='preset'] {
  color: var(--rf-color-text);
}

.queue-card__progress {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--rf-space-1) var(--rf-space-3);
  font-size: var(--rf-font-size-sm);
}

.queue-card__bar {
  flex: 1 0 100%;
  height: 0.25rem;
  border-radius: var(--rf-radius-pill);
  background: var(--p-content-border-color);
}

.queue-card__bar :deep(.p-progressbar-value) {
  border-radius: inherit;
  /* PrimeVue's slide of a second never ends while progress comes in, and it costs a layout for
     each frame. */
  transition: none;
  background: var(--rf-color-text);
}

.queue-card__step {
  color: var(--rf-color-text-muted);
}

.queue-card__figures {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2) var(--rf-space-4);
}

.queue-card__figures dt {
  font-size: var(--rf-font-size-xs);
}

.queue-card__figures dd {
  margin: 0;
  color: var(--rf-color-text);
}

.queue-card__share {
  color: var(--rf-color-text-muted);
}

.queue-card__problem {
  font-size: var(--rf-font-size-sm);
}

.queue-card__problem :deep(span) {
  min-width: 0;
  overflow-wrap: anywhere;
}

/* Three buttons and the menu fit one row of a 360 px screen; a narrower one leaves out the icons. */
.queue-card__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-1);
}

.queue-card__action {
  gap: 0.375rem;
  min-height: max(2.25rem, var(--rf-touch-target));
  padding-inline: 0.5rem;
}

/* As in the table: the danger shows under the pointer and the focus only. */
.queue-card__action[data-action='cancel']:focus-visible {
  color: var(--p-status-error-color);
}

/* A tapped button would keep its hover colour. */
@media (hover: hover) {
  .queue-card__action[data-action='cancel']:hover {
    color: var(--p-status-error-color);
  }
}

.queue-card__more {
  margin-inline-start: auto;
}

@container (width < 18rem) {
  .queue-card__action :deep(svg) {
    display: none;
  }
}

@container (width >= 36rem) {
  .queue-card__actions {
    gap: var(--rf-space-2);
  }

  .queue-card__more {
    margin-inline-start: 0;
  }
}
</style>
