<script setup lang="ts">
import { Hand, Minus, Pencil, Plus, TriangleAlert } from '@lucide/vue'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Popover from 'primevue/popover'
import { computed, nextTick, onMounted, ref, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import type {
  BatchResolution,
  MatrixColumn,
  Resolution,
  SourceEntry,
  TrackMatch,
  ValidationIssue,
} from '@/api/types'
import LanguageChip from '@/components/base/LanguageChip.vue'
import { findLanguage } from '@/components/base/languages'
import { type SourceStream, streamLanguage } from '@/components/media/streams'
import { fileName, formatList } from '@/components/shell/format'
import { useLanguageName } from '@/composables/useLanguageName'
import { useEditorStore } from '@/stores/editor'
import { useSourcesStore } from '@/stores/sources'
import { useSystemStore } from '@/stores/system'

import CandidatePicker from './CandidatePicker.vue'
import {
  type CellDifference,
  differencesFrom,
  entryTracks,
  MATCH_ICON,
  MATCH_MARK,
  matchOf,
  NAME_FIELDS,
  nameIssues,
  notableFields,
  ownIssues,
  ownStatus,
  pickedByHand,
  ROW_ICON,
  ROW_MARK,
  rowLabels,
  sharedIssues,
  withoutUndetectedCrop,
  sortRows,
  trackLabel,
  trackShort,
} from './matrix'
import GroupIssues from './GroupIssues.vue'
import NameFields from './NameFields.vue'
import RowIssues from './RowIssues.vue'

/**
 * One row per file and one column per output track, virtualised. Every cell with an action is
 * a button, reached with Tab; its popover holds the candidate picker, the row's issues or the
 * name fields.
 */
const props = defineProps<{
  resolution: BatchResolution
  problemsOnly: boolean
  /** The source id of the row to scroll to and focus first. */
  focus: string | null
}>()

const { t, locale } = useI18n()
const editor = useEditorStore()
const sources = useSourcesStore()
const system = useSystemStore()
const nameOf = useLanguageName()

/** Fixed, so that the virtual scroller can place rows without measuring them. */
const ROW_HEIGHT = 60

interface MatrixRow {
  path: string
  row: Resolution
  entry: SourceEntry | undefined
  label: string
  /** By column: the rule's match in this file (none for V and the name). */
  cells: (TrackMatch | undefined)[]
  /** By column: how the cell differs from the shown file's. */
  differences: (CellDifference | null)[]
  /** The issues of this file that the group does not share. */
  issues: ValidationIssue[]
  /** The errors and warnings of this file that the group shares, shown above the rows. */
  shared: number
  /** The row's mark, from its own issues; a difference from the shown file is a warning. */
  status: Resolution['status']
}

const columns = computed(() => props.resolution.columns ?? [])

const entriesByPath = computed(() => new Map(sources.entries.map((entry) => [entry.path, entry])))

/** The file the editor shows, which the other rows are compared with. */
const shownPath = computed(() => {
  const target = editor.target
  if (target?.kind === 'group') {
    const shown = sources.entries.find((entry) => entry.id === target.sourceId)
    if (shown !== undefined) return shown.path
  }
  return props.resolution.group?.representative ?? null
})

const tracksOf = computed(() => entryTracks(sources.entries))

const resolvedRows = computed(() => withoutUndetectedCrop(props.resolution.rows ?? []))

/** Issues (nearly) every file has: shown once above the rows, and not in any row's mark. */
const shared = computed(() => sharedIssues(resolvedRows.value))
const fileCount = computed(() => resolvedRows.value.length)

const allRows = computed<MatrixRow[]>(() => {
  const rows = resolvedRows.value
  const labels = rowLabels(rows, props.resolution.group?.members ?? [])
  const differences = differencesFrom(rows, columns.value, shownPath.value, tracksOf.value)
  return rows.map((row, index) => {
    const differs = differences.get(row.path)
    const issues = ownIssues(row, shared.value)
    const sharedCount = (row.issues ?? []).filter(
      (issue) => issue.severity !== 'info' && !issues.includes(issue),
    ).length
    return {
      path: row.path,
      row,
      entry: entriesByPath.value.get(row.path),
      label: labels[index] ?? fileName(row.path),
      cells: columns.value.map((column) => matchOf(row, column)),
      differences: differs ?? columns.value.map(() => null),
      issues,
      shared: sharedCount,
      status: ownStatus(row, issues, differs !== undefined),
    }
  })
})

/** The shared issues with the labels of the files that lack them. */
const sharedLines = computed(() => {
  const labels = new Map(allRows.value.map((item) => [item.path, item.label]))
  return shared.value.map(({ issue, without }) => ({
    issue,
    without: without.map((path) => labels.get(path) ?? fileName(path)),
  }))
})

/** Name fields that stand out, by row path; the other rows show theirs on hover and focus. */
const notable = computed(() => notableFields(resolvedRows.value))

const shownLabel = computed(
  () => allRows.value.find((item) => item.path === shownPath.value)?.label ?? '',
)

/** `null`: episode order; `c<i>`: the status of column `i`. */
const sortField = ref<string | null>(null)
const sortOrder = ref<1 | -1>(1)

const shownRows = computed(() => {
  const rows = props.problemsOnly
    ? allRows.value.filter((item) => item.status !== 'ok')
    : allRows.value
  const column = sortField.value?.startsWith('c') ? Number(sortField.value.slice(1)) : null
  return sortRows(rows, columns.value, column, sortOrder.value)
})

function onSort(event: { sortField?: unknown; sortOrder?: number | null }): void {
  sortField.value = typeof event.sortField === 'string' ? event.sortField : null
  sortOrder.value = event.sortOrder === -1 ? -1 : 1
}

/** A column's plain name (`Audio`, `Audio 2`) and its rule (`Japanese`, `jpn TrueHD→Opus`). */
interface Heading {
  name: string
  rule: string
}

const headings = computed<Heading[]>(() => {
  const count = { audio: 0, subtitle: 0 }
  for (const column of columns.value) {
    if (column.kind === 'audio' || column.kind === 'subtitle') count[column.kind] += 1
  }
  const numbers = { audio: 0, subtitle: 0 }
  return columns.value.map((column) => {
    if (column.kind === 'video') return { name: t('matrix.column.video'), rule: '' }
    if (column.kind === 'name') return { name: column.label, rule: '' }
    const n = (numbers[column.kind] += 1)
    const key = column.kind === 'audio' ? 'matrix.column.audio' : 'matrix.column.subtitles'
    const name = count[column.kind] > 1 ? t(`${key}N`, { n }) : t(key)
    // The server's label is `A1 jpn TrueHD→Opus 5.1`, or `A1 every track (defaults)`.
    const rule = column.label.replace(/^[AS]\d+\s*/, '').replace(/\s*\(defaults\)$/, '')
    return { name, rule: column.defaults ? defaultsRule(rule) : rule }
  })
})

/** The words of a defaults column: a listed language by its name; every track as kept. */
function defaultsRule(words: string): string {
  if (words === 'every track') return t('matrix.column.allTracks')
  return findLanguage(system.languages, words)?.english_name ?? words
}

function headingTitle(column: MatrixColumn): string | undefined {
  if (!column.defaults) return undefined
  return column.kind === 'audio'
    ? t('matrix.column.audioDefaults')
    : t('matrix.column.subtitleDefaults')
}

const defaultsNotes = computed(() => [
  ...new Set(columns.value.flatMap((column) => headingTitle(column) ?? [])),
])

/** `Audio 2 (eng DTS-HD MA→AAC 2.0)`: a column in a sentence. */
function columnName(index: number): string {
  const heading = headings.value[index]
  if (heading === undefined) return ''
  return heading.rule === ''
    ? heading.name
    : t('matrix.column.named', { name: heading.name, rule: heading.rule })
}

function rowState(status: Resolution['status']): string {
  switch (status) {
    case 'ok':
      return t('matrix.row.ok')
    case 'warning':
      return t('matrix.row.warning')
    case 'error':
      return t('matrix.row.error')
  }
}

function matchState(status: keyof typeof MATCH_MARK): string {
  switch (status) {
    case 'exact':
      return t('matrix.match.exact')
    case 'relaxed':
      return t('matrix.match.relaxed')
    case 'ambiguous':
      return t('matrix.match.ambiguous')
    case 'missing':
      return t('matrix.match.missing')
    case 'skipped':
      return t('matrix.match.skipped')
  }
}

function streamsText(streams: number[] | undefined): string {
  return (streams ?? []).map((stream) => `#${stream}`).join(' ')
}

/** Tracks in a row with one language mark: `Japanese #1`, `English #2 #3`. */
interface LanguageRun {
  language: string | null
  /** A commentary track, drawn pale as on the programme strip. */
  pale: boolean
  streams: number[]
}

function isCommentary(stream: SourceStream): boolean {
  return (stream.roles ?? []).some((role) => role.role === 'commentary')
}

/** The tracks a cell took, a language mark before each track of another language than the last. */
function cellRuns(item: MatrixRow, match: TrackMatch): LanguageRun[] {
  const tracks = tracksOf.value(item.path, match.kind) ?? []
  const byIndex = new Map(tracks.map((track) => [track.index, track]))
  const runs: LanguageRun[] = []
  for (const index of match.streams ?? []) {
    const track = byIndex.get(index)
    const language = track === undefined ? null : streamLanguage(track)
    const pale = track !== undefined && isCommentary(track)
    const last = runs.at(-1)
    if (last !== undefined && last.language === language && last.pale === pale) {
      last.streams.push(index)
    } else {
      runs.push({ language, pale, streams: [index] })
    }
  }
  return runs
}

/** `Japanese #1, English #2 #3`, as the marks show them. */
function runsText(runs: readonly LanguageRun[]): string[] {
  return runs.map((run) =>
    [languageName(run.language), streamsText(run.streams)].filter(Boolean).join(' '),
  )
}

/** `Differs from E01: an extra track English AC-3 2.0 “Commentary”`, for the cell's label. */
function differenceText(difference: CellDifference): string {
  const parts = [
    ...difference.extra.map((stream) =>
      t('matrix.differs.extra', { track: trackLabel(stream, nameOf) }),
    ),
    ...difference.absent.map((stream) =>
      t('matrix.differs.absent', { track: trackLabel(stream, nameOf) }),
    ),
  ]
  return t('matrix.differs.cell', {
    label: shownLabel.value,
    changes: formatList(parts, locale.value),
  })
}

/** The visible line of a cell that differs: each track with a plus or minus sign. */
function differenceLines(difference: CellDifference): { sign: 'extra' | 'absent'; text: string }[] {
  return [
    ...difference.extra.map((stream) => ({
      sign: 'extra' as const,
      text: trackShort(stream, nameOf),
    })),
    ...difference.absent.map((stream) => ({
      sign: 'absent' as const,
      text: trackShort(stream, nameOf),
    })),
  ]
}

/** The name `LanguageChip` shows, so that the cell's name holds its visible words. */
function languageName(tag: string | null): string | null {
  return tag === null ? null : nameOf(tag)
}

function videoSize(item: MatrixRow): string {
  const video = item.entry?.source?.video?.[0]
  return video === undefined ? '' : `${video.width}×${video.height}`
}

function picked(item: MatrixRow, column: MatrixColumn): boolean {
  const target = editor.target
  if (target?.kind !== 'group' || item.entry === undefined) return false
  if (column.kind !== 'audio' && column.kind !== 'subtitle') return false
  return pickedByHand(target.overrides[item.entry.id], column.kind, column.rule ?? -1)
}

function cellLabel(
  item: MatrixRow,
  index: number,
  column: MatrixColumn,
  match: TrackMatch,
): string {
  const difference = item.differences[index]
  const state = [
    difference ? differenceText(difference) : null,
    matchState(match.status),
    ...runsText(cellRuns(item, match)),
    match.message,
  ]
  if (picked(item, column)) state.push(t('matrix.cell.picked'))
  return t('matrix.cell.open', {
    column: columnName(index),
    label: item.label,
    state: formatList(
      state.filter((part): part is string => Boolean(part)),
      locale.value,
    ),
  })
}

function firstError(row: Resolution): string {
  return row.issues?.find((issue) => issue.severity === 'error')?.message ?? ''
}

function fieldValue(row: Resolution, field: (typeof NAME_FIELDS)[number]): string | null {
  const value = row.naming?.fields?.[field]
  return value === null || value === undefined ? null : String(value)
}

function isNotable(path: string, field: (typeof NAME_FIELDS)[number]): boolean {
  return notable.value.get(path)?.has(field) ?? false
}

/** `{season}`, as the naming template writes the field. */
function variable(field: string): string {
  return `{${field}}`
}

type Panel =
  | { kind: 'cell'; path: string; column: number }
  | { kind: 'issues'; path: string }
  | { kind: 'name'; path: string }

const popover = useTemplateRef<InstanceType<typeof Popover>>('popover')
const titleId = `${useId()}-title`
const panel = ref<Panel | null>(null)
const popoverOpen = ref(false)
/** The `data-focus-key` of the button the popover belongs to. */
let anchorKey: string | null = null

/** The open panel's row as the newest resolution has it. */
const panelRow = computed(() =>
  panel.value === null ? undefined : allRows.value.find((item) => item.path === panel.value?.path),
)

const cellPanel = computed(() => {
  const item = panelRow.value
  if (panel.value?.kind !== 'cell' || item === undefined) return null
  const column = columns.value[panel.value.column]
  const match = item.cells[panel.value.column]
  if (column === undefined || match === undefined) return null
  const source = item.entry?.source
  const difference = item.differences[panel.value.column]
  return {
    column,
    heading: columnName(panel.value.column),
    difference: difference ? differenceText(difference) : null,
    match,
    tracks: (match.kind === 'audio' ? source?.audio : source?.subtitles) ?? [],
    picked: picked(item, column),
  }
})

async function openPanel(next: Panel, event: Event): Promise<void> {
  const target = event.currentTarget as HTMLElement
  if (popoverOpen.value && target.dataset.focusKey === anchorKey) {
    popover.value?.hide()
    return
  }
  const moving = popoverOpen.value
  anchorKey = target.dataset.focusKey ?? null
  panel.value = next
  popover.value?.show(event, target)
  if (!moving) return
  // An open popover neither moves nor takes the focus when it gets another target.
  await nextTick()
  popover.value?.alignOverlay()
  document.querySelector<HTMLElement>('.matrix-popover [autofocus]')?.focus()
}

function closePanel(): void {
  popover.value?.hide()
  focusKey(anchorKey)
}

function buttonOf(key: string | null): HTMLElement | null {
  if (key === null) return null
  return root.value?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`) ?? null
}

function focusKey(key: string | null): void {
  buttonOf(key)?.focus()
}

/** Gives the open popover its button in the new rows: next to one that is gone, it would jump. */
function keepAnchor(): void {
  if (!popoverOpen.value) return
  const button = buttonOf(anchorKey)
  if (button === null) {
    popover.value?.hide()
    return
  }
  popover.value?.show({ currentTarget: button } as unknown as Event, button)
  popover.value?.alignOverlay()
}

function onShow(): void {
  popoverOpen.value = true
  keepAnchor()
}

// The DataTable renders its cells anew for every resolution, and the focused button goes with
// them: the same cell of the new rows takes the focus back.
let focusedKey: string | null = null
function onFocusin(event: FocusEvent): void {
  focusedKey = (event.target as HTMLElement).dataset.focusKey ?? null
}
watch(
  allRows,
  () => {
    keepAnchor()
    if (document.activeElement === document.body) focusKey(focusedKey)
  },
  { flush: 'post' },
)

/** Escape with the focus still on the cell closes the popover, not the matrix around it. */
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !popoverOpen.value) return
  event.preventDefault()
  closePanel()
}

const root = useTemplateRef<HTMLElement>('root')

onMounted(async () => {
  if (props.focus === null) return
  const index = shownRows.value.findIndex((item) => item.entry?.id === props.focus)
  if (index === -1) return
  root.value
    ?.querySelector('[data-pc-name="virtualscroller"]')
    ?.scrollTo({ top: index * ROW_HEIGHT })
  await nextTick()
  document.querySelector<HTMLElement>(`[data-row-mark="${props.focus}"]`)?.focus()
})
</script>

<template>
  <div ref="root" class="matrix" @keydown="onKeydown" @focusin="onFocusin">
    <p class="rf-sr-only">{{ t('matrix.keyboard') }}</p>
    <GroupIssues v-if="sharedLines.length > 0" :issues="sharedLines" :count="fileCount" />
    <p v-if="shownRows.length === 0" class="matrix__empty" data-state="empty">
      {{
        shared.some(({ issue }) => issue.severity !== 'info')
          ? t('matrix.noOwnProblems', { label: shownLabel })
          : t('matrix.noProblems', { label: shownLabel })
      }}
    </p>
    <!-- The column headings' `title`, for a finger: a tap on a heading sorts. -->
    <p v-for="note in defaultsNotes" :key="note" class="matrix__defaults">{{ note }}</p>
    <DataTable
      v-if="shownRows.length > 0"
      :value="shownRows"
      data-key="path"
      lazy
      scrollable
      scroll-height="flex"
      :virtual-scroller-options="{ itemSize: ROW_HEIGHT }"
      :sort-field="sortField ?? undefined"
      :sort-order="sortOrder"
      :table-props="{ 'aria-label': t('matrix.table') }"
      class="matrix__table"
      @sort="onSort"
    >
      <Column field="file" :header="t('matrix.column.file')" sortable frozen>
        <template #body="{ data }">
          <button
            type="button"
            class="matrix__file"
            :data-status="data.status"
            :data-row-mark="data.entry?.id"
            :data-focus-key="`${data.path}|file`"
            :disabled="data.entry === undefined"
            :autofocus="
              (focus === null ? data.path === shownRows[0]?.path : data.entry?.id === focus) ||
              undefined
            "
            :aria-label="
              t('matrix.row.issues', { label: data.label, status: rowState(data.status) })
            "
            @click="openPanel({ kind: 'issues', path: data.path }, $event)"
          >
            <span
              class="matrix__mark"
              :data-mark="ROW_MARK[(data as MatrixRow).status]"
              aria-hidden="true"
            >
              <component :is="ROW_ICON[(data as MatrixRow).status]" :size="16" />
            </span>
            <span class="matrix__label" dir="ltr">{{ data.label }}</span>
          </button>
        </template>
      </Column>
      <Column
        v-for="(column, index) in columns"
        :key="`${column.kind}:${column.rule}`"
        :field="`c${index}`"
        :sortable="column.kind !== 'video'"
      >
        <template #header>
          <span class="matrix__heading" :title="headingTitle(column)">
            <span class="matrix__heading-name">{{ headings[index]?.name }}</span>
            <span v-if="headings[index]?.rule" class="matrix__heading-rule">{{
              headings[index]?.rule
            }}</span>
          </span>
        </template>
        <template #body="{ data }">
          <span v-if="data.row.job == null && column.kind === 'video'" class="matrix__unread">
            {{ firstError(data.row) || t('matrix.row.unreadable') }}
          </span>
          <span
            v-else-if="column.kind === 'video'"
            class="matrix__video"
            :aria-label="
              t('matrix.cell.video', {
                column: columnName(index),
                label: data.label,
                state: t('matrix.match.exact'),
                size: videoSize(data),
              })
            "
          >
            <span
              class="matrix__mark matrix__mark--exact"
              :data-mark="MATCH_MARK.exact"
              aria-hidden="true"
            >
              <component :is="MATCH_ICON.exact" :size="16" />
            </span>
            <span class="rf-mono">{{ videoSize(data) }}</span>
          </span>
          <div v-else-if="column.kind === 'name' && data.row.job" class="matrix__name">
            <button
              type="button"
              class="matrix__edit"
              data-role="edit-name"
              :data-focus-key="`${data.path}|name`"
              :disabled="data.entry === undefined"
              :aria-label="t('matrix.name.edit', { label: data.label })"
              @click="openPanel({ kind: 'name', path: data.path }, $event)"
            >
              <Pencil :size="14" aria-hidden="true" />
            </button>
            <span class="matrix__output" dir="ltr" :data-status="nameIssues(data.row)[0]?.severity">
              {{ fileName(data.row.job.output?.path ?? '') }}
            </span>
            <span
              v-if="data.row.naming"
              class="matrix__naming"
              :data-shown="
                notable.has(data.path) || (popoverOpen && panel?.path === data.path) || undefined
              "
            >
              <span class="matrix__source">
                {{
                  data.row.naming.source === 'file'
                    ? t('matrix.name.file')
                    : t('matrix.name.folder')
                }}
              </span>
              <template v-for="field in NAME_FIELDS" :key="field">
                <span
                  v-if="fieldValue(data.row, field) !== null || isNotable(data.path, field)"
                  class="matrix__field"
                  :data-field="field"
                  :data-notable="isNotable(data.path, field) || undefined"
                >
                  <span class="matrix__variable">{{ variable(field) }}</span>
                  {{ fieldValue(data.row, field) ?? t('matrix.name.empty') }}
                </span>
              </template>
            </span>
          </div>
          <button
            v-else-if="data.cells[index]"
            type="button"
            class="matrix__cell"
            :data-status="data.cells[index].status"
            :data-differs="data.differences[index] ? 'true' : undefined"
            :data-cell="`${column.kind}:${column.rule}`"
            :data-focus-key="`${data.path}|${column.kind}:${column.rule}`"
            :disabled="data.entry === undefined"
            :aria-label="cellLabel(data, index, column, data.cells[index])"
            @click="openPanel({ kind: 'cell', path: data.path, column: index }, $event)"
          >
            <span class="matrix__track">
              <span
                v-if="data.differences[index]"
                class="matrix__mark matrix__mark--differs"
                :data-mark="ROW_MARK.warning"
                aria-hidden="true"
              >
                <TriangleAlert :size="16" />
              </span>
              <span
                v-else
                class="matrix__mark"
                :data-mark="MATCH_MARK[(data.cells[index] as TrackMatch).status]"
                aria-hidden="true"
              >
                <component :is="MATCH_ICON[(data.cells[index] as TrackMatch).status]" :size="16" />
              </span>
              <template
                v-for="(run, at) in cellRuns(data, data.cells[index])"
                :key="`${at}:${run.streams[0]}`"
              >
                <LanguageChip
                  v-if="run.language"
                  :tag="run.language"
                  :pale="run.pale"
                  class="matrix__language"
                />
                <span class="rf-mono">{{ streamsText(run.streams) }}</span>
              </template>
              <span v-if="!data.cells[index].streams?.length" class="rf-mono">{{
                t('matrix.cell.none')
              }}</span>
              <Hand
                v-if="picked(data, column)"
                :size="14"
                aria-hidden="true"
                data-role="picked"
              /> </span
            >{{ ' '
            }}<span
              v-if="data.differences[index]"
              class="matrix__differences"
              :title="data.cells[index].message"
              data-role="differences"
            >
              <span
                v-for="(line, at) in differenceLines(data.differences[index])"
                :key="at"
                class="matrix__difference"
                :data-sign="line.sign"
              >
                <Plus v-if="line.sign === 'extra'" :size="12" aria-hidden="true" />
                <Minus v-else :size="12" aria-hidden="true" />
                {{ line.text }}
              </span>
            </span>
            <span v-else class="matrix__message" :title="data.cells[index].message">
              {{ data.cells[index].message }}
            </span>
          </button>
        </template>
      </Column>
    </DataTable>

    <Popover
      ref="popover"
      class="matrix-popover rf-sheet-top"
      :pt="{ root: { 'aria-labelledby': titleId } }"
      @show="onShow"
      @hide="popoverOpen = false"
    >
      <template v-if="panel !== null && panelRow?.entry !== undefined">
        <CandidatePicker
          v-if="cellPanel !== null"
          :title-id="titleId"
          :source-id="panelRow.entry.id"
          :label="panelRow.label"
          :column="cellPanel.column"
          :heading="cellPanel.heading"
          :difference="cellPanel.difference"
          :match="cellPanel.match"
          :tracks="cellPanel.tracks"
          :picked="cellPanel.picked"
          @done="closePanel"
        />
        <RowIssues
          v-else-if="panel.kind === 'issues'"
          :title-id="titleId"
          :source-id="panelRow.entry.id"
          :label="panelRow.label"
          :issues="panelRow.issues"
          :shared="panelRow.shared"
          :count="fileCount"
          @done="closePanel"
        />
        <NameFields
          v-else-if="panel.kind === 'name' && panelRow.row.naming"
          :title-id="titleId"
          :source-id="panelRow.entry.id"
          :label="panelRow.label"
          :naming="panelRow.row.naming"
          :overrides="panelRow.row.job?.output?.naming?.field_overrides ?? {}"
          :issues="panelRow.row.issues ?? []"
        />
      </template>
    </Popover>
  </div>
</template>

<style scoped>
.matrix {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.matrix__empty {
  color: var(--rf-color-text-muted);
}

.matrix__table {
  flex: 1 1 auto;
  min-height: 0;
}
.matrix__table :deep(tbody tr) {
  height: 60px;
}

.matrix__table :deep(td),
.matrix__table :deep(th) {
  padding: var(--rf-space-1) var(--rf-space-2);
  white-space: nowrap;
}

.matrix__file,
.matrix__cell,
.matrix__edit {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
  padding: var(--rf-space-1);
  border: 1px solid transparent;
  border-radius: var(--rf-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

@media (hover: hover) {
  .matrix__file:hover,
  .matrix__cell:hover,
  .matrix__edit:hover {
    border-color: var(--rf-color-border);
    background: var(--rf-color-surface-hover);
  }
}

.matrix__cell {
  flex-direction: column;
  align-items: flex-start;
  gap: 0;
  max-width: 20rem;
}

.matrix__defaults {
  display: none;
}

@media (pointer: coarse) {
  .matrix__defaults {
    display: block;
    margin: 0;
    color: var(--rf-color-text-muted);
    font-size: var(--rf-font-size-xs);
  }
}

.matrix__heading {
  display: inline-flex;
  flex-direction: column;
  line-height: 1.25;
}

.matrix__heading-rule {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  font-weight: var(--rf-font-weight-normal);
}

.matrix__differences {
  display: flex;
  overflow: hidden;
  gap: var(--rf-space-2);
  max-width: 100%;
  color: var(--p-status-warn-color);
  font-size: var(--rf-font-size-xs);
}

.matrix__difference {
  display: inline-flex;
  align-items: center;
  gap: 0.125rem;
  white-space: nowrap;
}

.matrix__track {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
}

.matrix__mark {
  display: inline-flex;
  flex: none;
}

.matrix__video {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
}

.matrix__language {
  font-size: inherit;
}

[data-status='ok'] > .matrix__mark,
[data-status='exact'] .matrix__mark,
.matrix__mark--exact {
  color: var(--p-status-ok-color);
}

[data-status='warning'] > .matrix__mark,
[data-differs='true'] .matrix__mark--differs,
[data-status='relaxed'] .matrix__mark,
[data-status='ambiguous'] .matrix__mark {
  color: var(--p-status-warn-color);
}

[data-status='error'] > .matrix__mark,
[data-status='missing'] .matrix__mark {
  color: var(--p-status-error-color);
}

[data-status='skipped'] .matrix__mark {
  color: var(--rf-color-text-muted);
}

.matrix__message {
  overflow: hidden;
  max-width: 100%;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  text-overflow: ellipsis;
}

.matrix__unread {
  color: var(--p-status-error-color);
}

.matrix__name {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  column-gap: var(--rf-space-2);
}

.matrix__output {
  font-family: var(--rf-font-mono);
}

.matrix__output[data-status='error'] {
  color: var(--p-status-error-color);
}

.matrix__naming {
  display: flex;
  grid-column: 2;
  gap: var(--rf-space-2);
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  visibility: hidden;
}

/* The parsed fields repeat on every row: shown where one stands out, or on the row in use. */
.matrix__naming[data-shown],
.matrix__table :deep(tr:hover) .matrix__naming,
.matrix__table :deep(tr:focus-within) .matrix__naming {
  visibility: visible;
}

/* Without a pointer no row can be hovered: every row shows them. */
@media (hover: none) {
  .matrix__naming {
    visibility: visible;
  }
}

.matrix__field[data-notable] {
  color: var(--rf-color-text);
}

.matrix__edit {
  grid-row: 1 / span 2;
}

.matrix__variable {
  font-family: var(--rf-font-mono);
}

/* The group's issues may fill a phone's screen: the table keeps a few rows of its own, and the
   dialog scrolls. */
:root[data-layout='phone'] .matrix__table {
  flex: none;
  height: min(20rem, 60dvh);
}

/* The file's column stays in sight while the others scroll: it must leave them room. */
:root[data-layout='phone'] .matrix__label {
  max-width: 28vw;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (pointer: coarse) {
  .matrix__file,
  .matrix__cell,
  .matrix__edit {
    min-height: var(--rf-touch-target);
  }

  .matrix__edit {
    justify-content: center;
    min-width: var(--rf-touch-target);
  }
}
</style>
