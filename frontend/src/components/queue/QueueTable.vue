<script setup lang="ts">
import {
  ArrowDown,
  ArrowUp,
  Copy,
  FilePenLine,
  FolderOpen,
  ListVideo,
  LoaderCircle,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  ScrollText,
  Square,
  Trash2,
} from '@lucide/vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable, { type DataTableRowReorderEvent } from 'primevue/datatable'
import ProgressBar from 'primevue/progressbar'
import vTooltip from 'primevue/tooltip'
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRouter } from 'vue-router'

import { ApiError } from '@/api/client'
import type { QueueJob } from '@/api/types'
import { SEVERITY_ICON, useSeverityLabel } from '@/components/base/severity'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { focusLost, focusWorkspace } from '@/components/shell/focus'
import { fileName } from '@/components/shell/format'
import { platform } from '@/platform'
import { useEditorStore } from '@/stores/editor'
import { useQueueStore } from '@/stores/queue'
import { SourceOpenError } from '@/stores/sources'
import { useSystemStore } from '@/stores/system'
import { TaskLostError } from '@/stores/tasks'
import { useUiStore } from '@/stores/ui'

import EncoderFixes from './EncoderFixes.vue'
import {
  canMove,
  encoderUnavailable,
  isHeld,
  type JobAction,
  jobActions,
  jobStateLabel,
  liveColumns,
  moveTarget,
  outputPath,
  sourceName,
  STATE_TONE,
} from './format'
import { identityLine } from './identity'
import JobStateMark from './JobStateMark.vue'

const emit = defineEmits<{ openLog: [jobId: string, opener: HTMLElement] }>()

const { t, n } = useI18n()
const severityLabel = useSeverityLabel()
const queue = useQueueStore()
const editor = useEditorStore()
const system = useSystemStore()
const ui = useUiStore()
const router = useRouter()
const root = useTemplateRef<HTMLElement>('root')

/** Reveal is the desktop app's; the web platform has no file manager to open. */
const canReveal = platform.kind === 'desktop'
/** The job being loaded into the editor. */
const editing = ref<string | null>(null)

const rows = computed(() =>
  queue.jobs.map((job, index) => ({
    job,
    index,
    movable: canMove(job),
    up: moveTarget(queue.jobs, index, -1),
    down: moveTarget(queue.jobs, index, 1),
    actions: jobActions(job, canReveal, isHeld(job, queue.processing, queue.only)),
    live: liveColumns(job, t, n),
    identity: identityLine(job),
  })),
)

/** A failed job shows its error and issues under its row. */
const expanded = computed<Record<string, boolean>>(() =>
  Object.fromEntries(
    queue.jobs
      .filter((job) => job.error || (job.state === 'failed' && (job.issues ?? []).length > 0))
      .map((job) => [job.id, true]),
  ),
)

/**
 * What the job's video does, by label: its own encoder (not the preset's), a copy, or a
 * metadata edit.
 */
function encoderName(job: QueueJob): string | null {
  if (job.settings.output?.edit_in_place) return t('queue.table.metadataEdit')
  const video = job.settings.video
  if (video === undefined) return null
  if (video.passthrough) return t('queue.table.videoCopy')
  return system.definitions?.video_encoders?.[video.encoder]?.label ?? video.encoder
}

function inPlaceTip(job: QueueJob): { value: string; id: string } {
  return {
    value: t('queue.table.inPlaceTip', { path: job.settings.source.path }),
    id: `queue-in-place-${job.id}`,
  }
}

// PrimeVue's tooltip shows on hover, or with `.focus` on focus only: this one does both.
function showTip(event: FocusEvent): void {
  event.target?.dispatchEvent(new MouseEvent('mouseenter'))
}

function hideTip(event: FocusEvent): void {
  event.target?.dispatchEvent(new MouseEvent('mouseleave'))
}

/** A failed job's issues, without the ones its error already quotes. */
function otherIssues(job: QueueJob): NonNullable<QueueJob['issues']> {
  const error = job.error ?? ''
  return (job.issues ?? []).filter((issue) => !error.includes(issue.message))
}

/** The API client has shown the problem as a toast. */
async function run(action: () => Promise<unknown>): Promise<void> {
  try {
    await action()
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
  }
}

/** Loads the job into the editor; `path`: the field to show there (its tab opens). */
async function edit(job: QueueJob, path?: string): Promise<void> {
  if (editing.value !== null) return
  editing.value = job.id
  try {
    await editor.loadJob(job.settings)
    await router.push({ name: 'workspace' })
    await nextTick()
    focusWorkspace()
    if (path !== undefined) ui.reveal(path)
  } catch (error) {
    // The source could not be opened; the reason is a toast already.
    const shown =
      error instanceof ApiError ||
      error instanceof SourceOpenError ||
      error instanceof TaskLostError
    if (!shown) throw error
  } finally {
    editing.value = null
  }
}

function act(action: JobAction, job: QueueJob, event: Event): void {
  switch (action) {
    case 'start':
      void run(() => queue.start([job.id]))
      return
    case 'pause':
      void run(() => queue.pause(job.id))
      return
    case 'resume':
      void run(() => queue.resume(job.id))
      return
    case 'cancel':
      void run(() => queue.cancel(job.id))
      return
    case 'retry':
      void run(() => queue.retry(job.id))
      return
    case 'duplicate':
      void run(() => queue.duplicate(job.id))
      return
    case 'remove':
      void run(() => queue.remove(job.id))
      return
    case 'edit':
      void edit(job)
      return
    case 'log':
      emit('openLog', job.id, event.currentTarget as HTMLElement)
      return
    case 'reveal': {
      const path = outputPath(job)
      if (path !== null) void platform.revealInFolder(path)
      return
    }
  }
}

function actionLabel(action: JobAction, name: string): string {
  switch (action) {
    case 'start':
      return t('queue.actions.start', { job: name })
    case 'pause':
      return t('queue.actions.pause', { job: name })
    case 'resume':
      return t('queue.actions.resume', { job: name })
    case 'cancel':
      return t('queue.actions.cancel', { job: name })
    case 'retry':
      return t('queue.actions.retry', { job: name })
    case 'duplicate':
      return t('queue.actions.duplicate', { job: name })
    case 'edit':
      return t('queue.actions.edit', { job: name })
    case 'remove':
      return t('queue.actions.remove', { job: name })
    case 'log':
      return t('queue.actions.log', { job: name })
    case 'reveal':
      return t('queue.actions.reveal', { job: name })
  }
}

function actionTip(action: JobAction): string {
  switch (action) {
    case 'start':
      return t('queue.actionTips.start')
    case 'pause':
      return t('queue.actionTips.pause')
    case 'resume':
      return t('queue.actionTips.resume')
    case 'cancel':
      return t('queue.actionTips.cancel')
    case 'retry':
      return t('queue.actionTips.retry')
    case 'duplicate':
      return t('queue.actionTips.duplicate')
    case 'edit':
      return t('queue.actionTips.edit')
    case 'remove':
      return t('queue.actionTips.remove')
    case 'log':
      return t('queue.actionTips.log')
    case 'reveal':
      return t('queue.actionTips.reveal')
  }
}

const ICONS = {
  start: Play,
  pause: Pause,
  resume: Play,
  cancel: Square,
  retry: RotateCcw,
  duplicate: Copy,
  edit: Pencil,
  remove: Trash2,
  log: ScrollText,
  reveal: FolderOpen,
} as const

/** The row button that had the focus before the jobs changed: its job, action and place. */
let focused: { jobId: string; name: string | null; index: number; row: number } | null = null

function rowButtons(group: Element | null | undefined): HTMLButtonElement[] {
  return [...(group?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
}

function buttonName(button: Element): string | null {
  return button.getAttribute('data-action') ?? button.getAttribute('data-move')
}

function usable(button: HTMLButtonElement | undefined): button is HTMLButtonElement {
  return button !== undefined && !button.disabled
}

/** Cancel and Remove ask for no confirmation: a second Enter must not land on them. */
function harmless(button: HTMLButtonElement): boolean {
  const action = button.dataset.action
  return action !== undefined && action !== 'cancel' && action !== 'remove'
}

// A state change swaps a row's buttons (Pause for Resume) and a removal drops the row: the
// focused button goes away, and the focus goes to the button that took its place.
watch(
  rows,
  () => {
    focused = null
    const active = document.activeElement
    const group = active?.closest('[data-job]')
    const jobId = group?.getAttribute('data-job')
    if (!jobId || !group || !root.value?.contains(group)) return
    // The page still shows the rows from before the change.
    const row = [...root.value.querySelectorAll('[data-job]')].indexOf(group)
    const index = rowButtons(group).indexOf(active as HTMLButtonElement)
    focused = { jobId, name: active ? buttonName(active) : null, index, row }
  },
  { flush: 'pre' },
)

watch(
  rows,
  () => {
    const before = focused
    focused = null
    if (before === null || !focusLost()) return
    const groups = [...(root.value?.querySelectorAll('[data-job]') ?? [])]
    const same = groups.find((found) => found.getAttribute('data-job') === before.jobId)
    // A removed job's place goes to the job after it, else to the new last one.
    const group = same ?? groups[Math.min(before.row, groups.length - 1)]
    const buttons = rowButtons(group)
    const target =
      buttons.find((button) => usable(button) && buttonName(button) === before.name) ??
      // The job's new state brought its own action first (Resume for Pause, Retry for Cancel).
      (same === undefined
        ? undefined
        : buttons.find((button) => usable(button) && harmless(button))) ??
      buttons.slice(before.index).find(usable) ??
      buttons.slice(0, before.index).findLast(usable)
    if (target !== undefined) target.focus()
    else root.value?.querySelector<HTMLElement>('.queue-table__empty-link')?.focus()
  },
  { flush: 'post' },
)

function onReorder(event: DataTableRowReorderEvent): void {
  if (event.dragIndex === event.dropIndex) return
  const ids = (event.value as { job: QueueJob }[]).map((row) => row.job.id)
  void run(() => queue.reorder(ids))
}

/** Up or down to the place of the job at `to`; the focus stays on the moved job's button. */
async function move(index: number, to: number | null): Promise<void> {
  if (to === null) return
  const jobs = queue.jobs
  const moved = jobs[index]
  const other = jobs[to]
  if (moved === undefined || other === undefined) return
  // The two jobs swap the places they had among themselves; the others do not move.
  const ids = to < index ? [moved.id, other.id] : [other.id, moved.id]
  const done = run(() => queue.reorder(ids))
  await nextTick()
  const row = root.value?.querySelector(`[data-job="${moved.id}"]`)
  const first = to < index ? '[data-move="up"]' : '[data-move="down"]'
  const second = to < index ? '[data-move="down"]' : '[data-move="up"]'
  const target =
    row?.querySelector<HTMLElement>(`${first}:not(:disabled)`) ??
    row?.querySelector<HTMLElement>(`${second}:not(:disabled)`)
  target?.focus()
  await done
}
</script>

<template>
  <div ref="root" class="queue-table">
    <div v-if="queue.loaded && rows.length === 0" class="queue-table__empty" data-state="empty">
      <ListVideo class="queue-table__empty-icon" :size="40" aria-hidden="true" />
      <h2 class="queue-table__empty-title">{{ t('queue.empty.title') }}</h2>
      <p class="queue-table__empty-text">{{ t('queue.empty.text') }}</p>
      <RouterLink :to="{ name: 'workspace' }" class="queue-table__empty-link">
        {{ t('queue.empty.link') }}
      </RouterLink>
    </div>
    <DataTable
      v-else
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
          </template>
        </template>
      </Column>
      <Column
        :header="t('queue.columns.fps')"
        header-class="queue-table__number"
        body-class="queue-table__number rf-mono"
      >
        <template #body="{ data }">
          <span data-field="fps">{{ data.live.fps }}</span>
        </template>
      </Column>
      <Column
        :header="t('queue.columns.speed')"
        header-class="queue-table__number"
        body-class="queue-table__number rf-mono"
      >
        <template #body="{ data }">
          <span data-field="speed">{{ data.live.speed }}</span>
        </template>
      </Column>
      <Column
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
              @click="move(data.index, data.up)"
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
              @click="move(data.index, data.down)"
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
              @click="act(action, data.job, $event)"
            >
              <template #icon>
                <LoaderCircle
                  v-if="action === 'edit' && editing === data.job.id"
                  class="queue-table__spin"
                  :size="18"
                  aria-hidden="true"
                />
                <component :is="ICONS[action]" v-else :size="18" aria-hidden="true" />
              </template>
            </FocusSafeButton>
          </div>
        </template>
      </Column>
      <template #expansion="{ data }">
        <div class="queue-table__problem" data-field="problem">
          <p v-if="data.job.error" class="queue-table__error" data-field="error">
            <component :is="SEVERITY_ICON.error" :size="16" aria-hidden="true" />
            <span>{{ data.job.error }}</span>
          </p>
          <ul v-if="otherIssues(data.job).length > 0" class="queue-table__issues">
            <li
              v-for="(issue, index) in otherIssues(data.job)"
              :key="`${issue.code}:${index}`"
              :class="`queue-table__issue--${issue.severity}`"
              :data-severity="issue.severity"
            >
              <component
                :is="SEVERITY_ICON[issue.severity as 'error']"
                :size="16"
                aria-hidden="true"
              />
              <span class="rf-sr-only">{{ severityLabel(issue.severity) }}: </span>
              <span>{{ issue.message }}</span>
            </li>
          </ul>
          <EncoderFixes
            v-if="encoderUnavailable(data.job)"
            :job="data.job"
            :issue="encoderUnavailable(data.job)!"
            @choose="(path: string) => edit(data.job, path)"
          />
        </div>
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

.queue-table__empty {
  display: grid;
  justify-items: center;
  gap: var(--rf-space-3);
  padding: var(--rf-space-6) var(--rf-space-4);
  color: var(--rf-color-text-muted);
  text-align: center;
}

.queue-table__empty-title {
  margin: 0;
  color: var(--rf-color-text);
  font-size: var(--rf-text-heading);
}

.queue-table__empty-text {
  margin: 0;
}

.queue-table__empty-link {
  color: var(--rf-color-primary);
  font-weight: var(--rf-font-weight-medium);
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

.queue-table :deep(.p-datatable-tbody > tr:hover) {
  background: var(--rf-color-surface-hover);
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
  white-space: nowrap;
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

.queue-table__bar {
  height: 0.25rem;
  margin-block: var(--rf-space-1);
  border-radius: var(--rf-radius-pill);
  background: var(--p-content-border-color);
}

.queue-table__bar :deep(.p-progressbar-value) {
  border-radius: inherit;
  background: var(--rf-color-text);
}

.queue-table__percent,
.queue-table__step,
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

/* Cancel and Remove ask for no confirmation: they show their danger under the pointer and the
   focus, so the rows are not a column of red. */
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

.queue-table__problem {
  display: grid;
  gap: var(--rf-space-2);
  padding-inline-start: var(--rf-space-6);
}

.queue-table__error,
.queue-table__issues li {
  display: flex;
  align-items: flex-start;
  gap: var(--rf-space-2);
  margin: 0;
}

.queue-table__error svg,
.queue-table__issues svg {
  flex: none;
  margin-top: 0.15em;
}

.queue-table__error,
.queue-table__issue--error {
  color: var(--p-status-error-color);
}

.queue-table__issue--warning {
  color: var(--p-status-warn-color);
}

.queue-table__issues {
  display: grid;
  gap: var(--rf-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
