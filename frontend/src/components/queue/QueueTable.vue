<script setup lang="ts">
import { ArrowDown, ArrowUp, FilePenLine, LoaderCircle } from '@lucide/vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable, { type DataTableRowReorderEvent } from 'primevue/datatable'
import ProgressBar from 'primevue/progressbar'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { QueueJob } from '@/api/types'
import { vTooltip } from '@/components/base/tooltip'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { fileName } from '@/components/shell/format'

import { type JobAction, jobStateLabel, outputPath, sourceName, STATE_TONE } from './format'
import JobFfmpeg from './JobFfmpeg.vue'
import JobProblem from './JobProblem.vue'
import JobStateMark from './JobStateMark.vue'
import type { JobRow } from './useJobActions'
import { ACTION_ICON, useJobText } from './useJobText'

/** The queue's jobs as a table, where it has the room (`QueueJobs`). */
const props = defineProps<{
  rows: JobRow[]
  /** The speed and the time left stand under the progress bar, not in columns. */
  narrow?: boolean
  /** The job being loaded into the editor. */
  editing: string | null
}>()
const emit = defineEmits<{
  act: [action: JobAction, job: QueueJob, button: HTMLElement]
  move: [row: JobRow, way: 'up' | 'down']
  reorder: [ids: string[]]
  /** Open the job in the workspace at the field `path`. */
  choose: [job: QueueJob, path: string]
}>()

const { t } = useI18n()
const { actionLabel, actionTip, encoderName, inPlaceText } = useJobText()

/** A failed job shows its error and issues under its row. */
const expanded = computed<Record<string, boolean>>(() =>
  Object.fromEntries(props.rows.filter((row) => row.problem).map((row) => [row.job.id, true])),
)

function inPlaceTip(job: QueueJob): { value: string; id: string } {
  return { value: inPlaceText(job), id: `queue-in-place-${job.id}` }
}

// PrimeVue's tooltip shows on hover, or with `.focus` on focus only: this one does both.
function showTip(event: FocusEvent): void {
  event.target?.dispatchEvent(new MouseEvent('mouseenter'))
}

function hideTip(event: FocusEvent): void {
  event.target?.dispatchEvent(new MouseEvent('mouseleave'))
}

function onReorder(event: DataTableRowReorderEvent): void {
  if (event.dragIndex === event.dropIndex) return
  emit(
    'reorder',
    (event.value as JobRow[]).map((row) => row.job.id),
  )
}
</script>

<template>
  <div class="queue-table" :class="{ 'queue-table--narrow': narrow }">
    <DataTable
      :value="rows"
      data-key="job.id"
      :expanded-rows="expanded"
      :table-props="{ 'aria-label': t('queue.table.label') }"
      :row-class="(row: { movable: boolean }) => (row.movable ? undefined : 'queue-table__fixed')"
      scrollable
      @row-reorder="onReorder"
    >
      <Column row-reorder body-class="queue-table__handle" header-class="queue-table__handle">
        <template #header>
          <span class="rf-sr-only">{{ t('queue.columns.drag') }}</span>
        </template>
      </Column>
      <Column :header="t('queue.columns.state')" body-class="queue-table__state">
        <template #body="{ data }">
          <JobStateMark
            :state="data.job.state"
            :tone="STATE_TONE[data.job.state as QueueJob['state']]"
            :label="jobStateLabel(data.job, t)"
          />
        </template>
      </Column>
      <Column :header="t('queue.columns.job')" body-class="queue-table__job">
        <template #body="{ data }">
          <span
            v-tooltip.top="data.job.settings.source.path"
            class="queue-table__identity"
            data-field="source"
          >
            {{ data.identity }}
          </span>
          <span
            v-if="data.job.settings.output?.edit_in_place"
            v-tooltip.top="inPlaceTip(data.job)"
            class="queue-table__in-place"
            tabindex="0"
            :aria-describedby="inPlaceTip(data.job).id"
            data-field="output"
            data-in-place
            @focus="showTip"
            @blur="hideTip"
          >
            <FilePenLine :size="14" aria-hidden="true" />
            {{ t('queue.table.inPlace') }}
          </span>
          <span
            v-else-if="outputPath(data.job)"
            v-tooltip.top="outputPath(data.job)"
            class="queue-table__file rf-mono"
            data-field="output"
            dir="ltr"
          >
            {{ fileName(outputPath(data.job) ?? '') }}
          </span>
          <JobFfmpeg :job="data.job" />
        </template>
      </Column>
      <Column :header="t('queue.columns.preset')" body-class="queue-table__preset">
        <template #body="{ data }">
          <span data-field="preset">{{ data.job.settings.preset_name ?? '—' }}</span>
          <span v-if="encoderName(data.job)" class="queue-table__encoder" data-field="encoder">
            {{ encoderName(data.job) }}
          </span>
        </template>
      </Column>
      <Column :header="t('queue.columns.progress')" body-class="queue-table__progress">
        <template #body="{ data }">
          <template v-if="data.live.percent !== null">
            <ProgressBar
              :value="data.live.percent"
              :show-value="false"
              class="queue-table__bar"
              :pt="{ root: { 'aria-label': t('queue.columns.progress') } }"
            />
            <span class="queue-table__percent rf-mono" data-field="percent">
              {{ data.live.percentText }}
            </span>
            <span v-if="data.live.step" class="queue-table__step" data-field="step">
              {{ data.live.step }}
            </span>
            <span v-if="narrow && data.live.fps" class="queue-table__figures">
              <span data-field="fps">{{ data.live.fps }}</span>
              <span data-field="speed">{{ data.live.speed }}</span>
            </span>
            <span v-if="narrow && data.live.eta" class="queue-table__figures">
              {{ t('queue.columns.eta') }}
              <span data-field="eta">{{ data.live.eta }}</span>
            </span>
          </template>
        </template>
      </Column>
      <Column
        v-if="!narrow"
        :header="t('queue.columns.fps')"
        header-class="queue-table__number"
        body-class="queue-table__number rf-mono"
      >
        <template #body="{ data }">
          <span data-field="fps">{{ data.live.fps }}</span>
        </template>
      </Column>
      <Column
        v-if="!narrow"
        :header="t('queue.columns.speed')"
        header-class="queue-table__number"
        body-class="queue-table__number rf-mono"
      >
        <template #body="{ data }">
          <span data-field="speed">{{ data.live.speed }}</span>
        </template>
      </Column>
      <Column
        v-if="!narrow"
        :header="t('queue.columns.eta')"
        header-class="queue-table__number"
        body-class="queue-table__number rf-mono"
      >
        <template #body="{ data }">
          <span data-field="eta">{{ data.live.eta }}</span>
        </template>
      </Column>
      <Column
        :header="t('queue.columns.size')"
        header-class="queue-table__number"
        body-class="queue-table__number rf-mono"
      >
        <template #body="{ data }">
          <span data-field="size">{{ data.live.size }}</span>
          <span v-if="data.live.share" class="queue-table__share" data-field="share">
            {{ data.live.share }}
          </span>
        </template>
      </Column>
      <Column body-class="queue-table__actions">
        <template #header>
          <span class="rf-sr-only">{{ t('queue.columns.actions') }}</span>
        </template>
        <template #body="{ data }">
          <div class="queue-table__buttons" :data-job="data.job.id" :data-state="data.job.state">
            <Button
              v-if="data.movable"
              text
              rounded
              size="small"
              severity="secondary"
              data-move="up"
              :disabled="data.up === null"
              :aria-label="t('queue.actions.moveUp', { job: sourceName(data.job) })"
              @click="emit('move', data, 'up')"
            >
              <template #icon><ArrowUp :size="18" aria-hidden="true" /></template>
            </Button>
            <Button
              v-if="data.movable"
              text
              rounded
              size="small"
              severity="secondary"
              data-move="down"
              :disabled="data.down === null"
              :aria-label="t('queue.actions.moveDown', { job: sourceName(data.job) })"
              @click="emit('move', data, 'down')"
            >
              <template #icon><ArrowDown :size="18" aria-hidden="true" /></template>
            </Button>
            <FocusSafeButton
              v-for="action in data.actions as JobAction[]"
              :key="action"
              v-tooltip.top="actionTip(action)"
              text
              rounded
              size="small"
              severity="secondary"
              :data-action="action"
              :disabled="action === 'edit' && editing !== null"
              :aria-busy="(action === 'edit' && editing === data.job.id) || undefined"
              :aria-label="actionLabel(action, sourceName(data.job))"
              @click="emit('act', action, data.job, $event.currentTarget as HTMLElement)"
            >
              <template #icon>
                <LoaderCircle
                  v-if="action === 'edit' && editing === data.job.id"
                  class="queue-table__spin"
                  :size="18"
                  aria-hidden="true"
                />
                <component :is="ACTION_ICON[action]" v-else :size="18" aria-hidden="true" />
              </template>
            </FocusSafeButton>
          </div>
        </template>
      </Column>
      <template #expansion="{ data }">
        <JobProblem
          class="queue-table__problem"
          :job="data.job"
          @choose="(path: string) => emit('choose', data.job, path)"
        />
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
/* A dense table: tighter cells than PrimeVue's, still following the density. */
.queue-table {
  --p-datatable-header-cell-padding: var(--rf-space-2);
  --p-datatable-body-cell-padding: var(--rf-space-2);

  min-width: 0;
}

.queue-table :deep(.p-datatable) {
  overflow: hidden;
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-lg);
  background: var(--rf-color-surface);
}

/* Column names as the group labels of the workspace: small capitals over the rows. */
.queue-table :deep(.p-datatable-thead > tr > th) {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-text-label);
  font-weight: var(--rf-font-weight-medium);
  letter-spacing: var(--rf-tracking-label);
  text-transform: uppercase;
  white-space: nowrap;
}

.queue-table :deep(.p-datatable-tbody > tr > td) {
  vertical-align: middle;
}

.queue-table :deep(.p-datatable-tbody > tr:last-child > td) {
  border-bottom: none;
}

@media (hover: hover) {
  .queue-table :deep(.p-datatable-tbody > tr:hover) {
    background: var(--rf-color-surface-hover);
  }
}

.queue-table :deep(.queue-table__handle) {
  width: 2rem;
  padding-inline: var(--rf-space-2) 0;
  color: var(--rf-color-text-muted);
  cursor: grab;
}

.queue-table :deep(.queue-table__fixed .queue-table__handle) {
  cursor: auto;
}

.queue-table :deep(.queue-table__fixed .p-datatable-reorderable-row-handle) {
  display: none;
}

.queue-table :deep(.queue-table__state) {
  min-width: 8rem;
}

.queue-table :deep(.job-state) {
  white-space: normal;
}

.queue-table :deep(.queue-table__job) {
  width: 40%;
  min-width: 11rem;
  padding-inline-start: var(--rf-space-3);
}

.queue-table__identity {
  display: block;
  font-weight: var(--rf-font-weight-medium);
  overflow-wrap: anywhere;
}

/* A path is copied, not read: one line, the whole of it in the tooltip. It takes the room the
   column has and asks for none, so a long name never widens the table. */
.queue-table__file {
  display: block;
  contain: inline-size;
  overflow: hidden;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queue-table__in-place {
  display: inline-flex;
  font-size: var(--rf-font-size-sm);
  align-items: center;
  gap: var(--rf-space-1);
  color: var(--rf-color-text-muted);
}

.queue-table__in-place svg {
  flex: none;
}

.queue-table :deep(.queue-table__preset) {
  white-space: nowrap;
}

.queue-table :deep(.queue-table__progress) {
  min-width: 7rem;
}

/* It has the speed and the time left too. */
.queue-table--narrow :deep(.queue-table__job) {
  width: 32%;
}

.queue-table--narrow :deep(.queue-table__progress) {
  width: 22%;
}

.queue-table__bar {
  height: 0.25rem;
  margin-block: var(--rf-space-1);
  border-radius: var(--rf-radius-pill);
  background: var(--p-content-border-color);
}

.queue-table__bar :deep(.p-progressbar-value) {
  border-radius: inherit;
  /* PrimeVue's slide of a second never ends while progress comes in, and it costs a layout for
     each frame. */
  transition: none;
  background: var(--rf-color-text);
}

.queue-table__percent,
.queue-table__step,
.queue-table__figures,
.queue-table__encoder,
.queue-table__share {
  display: block;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
}

.queue-table__percent {
  color: var(--rf-color-text);
  font-size: var(--rf-font-size-sm);
}

.queue-table__figures {
  display: flex;
  flex-wrap: wrap;
  column-gap: var(--rf-space-2);
  font-variant-numeric: tabular-nums;
}

.queue-table__share {
  font-family: var(--rf-font-family);
  font-variant-numeric: tabular-nums;
}

.queue-table :deep(.queue-table__number) {
  text-align: end;
  white-space: nowrap;
}

.queue-table :deep(th.queue-table__number .p-datatable-column-header-content) {
  justify-content: flex-end;
}

.queue-table__buttons {
  display: flex;
  flex-wrap: nowrap;
  justify-content: flex-end;
}

/* The table gives the last column what is left; the buttons keep their size, a row of seven
   still above the 24 px target size. */
.queue-table__buttons > :deep(.p-button) {
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
}

/* A small icon-only button's padding leaves less than the icon's width: it would shrink. */
.queue-table__buttons :deep(.p-button svg) {
  flex: none;
}

/* Cancel and Remove show their danger under the pointer and the focus only, so the rows are not
   a column of red. */
.queue-table__buttons
  :deep(:is([data-action='cancel'], [data-action='remove']):is(:hover, :focus-visible)) {
  color: var(--p-status-error-color);
}

.queue-table__spin {
  animation: queue-table-spin 1s linear infinite;
}

@keyframes queue-table-spin {
  to {
    transform: rotate(360deg);
  }
}

/* Like the file name, it takes the table's width and never widens it. */
.queue-table__problem {
  contain: inline-size;
  padding-inline-start: var(--rf-space-6);
}
</style>
