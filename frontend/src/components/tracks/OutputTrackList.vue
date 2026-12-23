<script setup lang="ts">
import { Ellipsis, FilePlus2, PencilLine, Plus, Upload, X } from '@lucide/vue'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Column from 'primevue/column'
import DataTable, { type DataTableRowReorderEvent } from 'primevue/datatable'
import Menu from 'primevue/menu'
import type { MenuItem } from 'primevue/menuitem'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { api, ApiError, unwrap } from '@/api/client'
import type {
  AudioOutputTrack,
  AudioStream,
  JsonPatchOp,
  SubtitleFileInfo,
  SubtitleOutputTrack,
  SubtitleStream,
} from '@/api/types'
import Section from '@/components/base/Section.vue'
import { vTooltip } from '@/components/base/tooltip'
import { type SourceStream, streamLabel } from '@/components/media/streams'
import { useJobSource } from '@/components/summary/useJobSource'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { platform } from '@/platform'
import { type DefaultsTarget, useDefaultsStore } from '@/stores/defaults'
import { useEditorStore } from '@/stores/editor'
import { useSystemStore } from '@/stores/system'

import AudioTrackRow from './AudioTrackRow.vue'
import BulkEditDialog from './BulkEditDialog.vue'
import { pickSubtitleFiles, SUBTITLE_FILE_FILTERS, uploadSubtitleFiles } from './external'
import { externalTrack } from './metadata'
import {
  addOps,
  followSelection,
  moveOp,
  newAudioTrack,
  type NewTrackContext,
  newSubtitleTrack,
  removeOp,
  type TrackList,
  unusedStreams,
} from './ops'
import SubtitleTrackRow from './SubtitleTrackRow.vue'

/** The job's output tracks of one list. */
const props = defineProps<{ list: TrackList }>()

const { t } = useI18n()
const phone = usePhoneLayout()
const editor = useEditorStore()
const system = useSystemStore()
const { source } = useJobSource()
const id = useId()

const root = useTemplateRef<HTMLElement>('root')
const addMenu = useTemplateRef<InstanceType<typeof Menu>>('addMenu')
const moreMenu = useTemplateRef<InstanceType<typeof Menu>>('moreMenu')
const moreOpen = ref(false)
const reloading = ref(false)
const defaults = useDefaultsStore()
const title = computed(() => t('tracks.output.title'))
const inGroup = computed(() => editor.target?.kind === 'group')
/** Scope `file` of a group: the template's rules fix the track list, the matrix picks per file. */
const fixedList = computed(() => editor.target?.kind === 'group' && editor.target.scope === 'file')
const defaultsTarget = computed<DefaultsTarget>(() => {
  const target = editor.target
  return target?.kind === 'group' ? { kind: 'group', groupId: target.groupId } : { kind: 'job' }
})

const audioTracks = computed<readonly AudioOutputTrack[]>(() => editor.job?.audio ?? [])
const subtitleTracks = computed<readonly SubtitleOutputTrack[]>(() => editor.job?.subtitles ?? [])
const audioStreams = computed<readonly AudioStream[]>(() => source.value?.audio ?? [])
const subtitleStreams = computed<readonly SubtitleStream[]>(() => source.value?.subtitles ?? [])

const tracks = computed(() => (props.list === 'audio' ? audioTracks.value : subtitleTracks.value))
const streams = computed<readonly SourceStream[]>(() =>
  props.list === 'audio' ? audioStreams.value : subtitleStreams.value,
)
/** DataTable rows: copies, since the job is frozen and the table must not hold it. */
const rows = computed(() => tracks.value.map((track, index) => ({ index, track })))
const unused = computed(() => unusedStreams(streams.value, tracks.value))

/** The selected tracks' places; they follow the tracks through a reorder. */
const selected = ref<number[]>([])
const bulkVisible = ref(false)
/** Bulk editing needs at least two tracks. */
const selectable = computed(() => rows.value.length > 1)
const allSelected = computed(
  () => rows.value.length > 0 && selected.value.length === rows.value.length,
)

watch(
  () => [editor.session, tracks.value] as const,
  ([session, after], [previousSession, before]) => {
    selected.value =
      session === previousSession && after.length > 1
        ? followSelection(before, after, selected.value)
        : []
  },
)

// The bulk buttons leave with the selection: the focus stays in the selection bar.
async function focusSelectAll(): Promise<void> {
  await nextTick()
  document.getElementById(`${id}-all`)?.focus()
}

function clearSelection(): void {
  selected.value = []
  void focusSelectAll()
}

let applied = false

function onApplied(): void {
  selected.value = []
  applied = true
}

function onBulkClosed(): void {
  if (!applied) return
  applied = false
  void focusSelectAll()
}

function select(index: number, on: boolean): void {
  const others = selected.value.filter((other) => other !== index)
  selected.value = on ? [...others, index].toSorted((a, b) => a - b) : others
}

function selectAll(on: boolean): void {
  selected.value = on ? rows.value.map((row) => row.index) : []
}

const addingExternal = ref<'server' | 'device' | null>(null)

/** Picked subtitle files become copied tracks at the end of the list: one undo step. */
async function addExternal(
  from: 'server' | 'device',
  pick: () => Promise<SubtitleFileInfo[]>,
): Promise<void> {
  if (addingExternal.value !== null || inGroup.value) return
  const session = editor.session
  addingExternal.value = from
  try {
    const infos = await pick()
    if (infos.length === 0 || editor.session !== session || editor.job === null) return
    editor.patch(
      infos.map(
        (info) =>
          ({
            op: 'add',
            path: '/subtitles/-',
            value: externalTrack(info, system.languages),
          }) as JsonPatchOp,
      ),
    )
  } finally {
    addingExternal.value = null
  }
}

/** The app's window can be on another device than its server: a phone sends its own files. */
const canUpload = platform.kind === 'web'
const deviceFiles = useTemplateRef<HTMLInputElement>('deviceFiles')
// Android has no type for most subtitle files, and would grey them out.
const deviceTypes = window.matchMedia?.('(pointer: coarse)').matches
  ? undefined
  : SUBTITLE_FILE_FILTERS.join(',')

function chooseDeviceFiles(): void {
  if (addingExternal.value === null && !inGroup.value) deviceFiles.value?.click()
}

function sendDeviceFiles(event: Event): void {
  const input = event.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  // The same file can be chosen again.
  input.value = ''
  if (files.length > 0) void addExternal('device', () => uploadSubtitleFiles(files))
}

function context(): NewTrackContext {
  return {
    definitions: system.definitions,
    container: editor.job?.output?.container,
    draft: editor.draft,
    usable: (encoder) => system.encoderStatus(encoder)?.state !== 'unavailable',
  }
}

function adds(chosen: readonly SourceStream[]): JsonPatchOp[] {
  if (props.list === 'audio') {
    const ctx = context()
    return addOps('audio', chosen as AudioStream[], audioTracks.value, (stream, existing) =>
      newAudioTrack(stream, existing, ctx),
    )
  }
  return addOps('subtitles', chosen as SubtitleStream[], subtitleTracks.value, (stream, existing) =>
    newSubtitleTrack(stream, existing, { draft: editor.draft }),
  )
}

/** One item per source track, then one that adds every source track without an output track. */
const addItems = computed(() => [
  ...streams.value.map((stream) => ({
    label: streamLabel(stream),
    command: () => editor.patch(adds([stream])),
  })),
  { separator: true },
  {
    label: t('tracks.output.addUnused', { count: unused.value.length }),
    class: 'output-tracks__add-unused',
    disabled: unused.value.length === 0,
    command: () => editor.patch(adds(unused.value)),
  },
])

async function focusIn(index: number, selectors: string[]): Promise<void> {
  await nextTick()
  const row = root.value?.querySelector(`[data-path="${props.list}[${index}]"]`)
  for (const selector of selectors) {
    const found = row?.querySelector<HTMLElement>(`${selector}:not(:disabled)`)
    if (found) {
      found.focus()
      return
    }
  }
}

/** A move from the buttons keeps the focus on the moved track's button. */
function move(from: number, to: number): void {
  if (to < 0 || to >= tracks.value.length || to === from) return
  editor.patch([moveOp(props.list, from, to)])
  const first = to < from ? '[data-move="up"]' : '[data-move="down"]'
  const other = to < from ? '[data-move="down"]' : '[data-move="up"]'
  void focusIn(to, [first, other])
}

function onReorder(event: DataTableRowReorderEvent): void {
  if (event.dragIndex !== event.dropIndex) {
    editor.patch([moveOp(props.list, event.dragIndex, event.dropIndex)])
  }
}

async function remove(index: number): Promise<void> {
  editor.patch([removeOp(props.list, index)])
  const left = tracks.value.length
  if (left === 0) {
    await nextTick()
    root.value?.querySelector<HTMLElement>('[data-action="add"]')?.focus()
    return
  }
  await focusIn(Math.min(index, left - 1), ['[data-action="remove"]'])
}

/** Drafts the source again with the job's preset and takes this list from it: one undo step. */
async function reload(): Promise<void> {
  const target = editor.target
  if (target?.kind !== 'job' || reloading.value) return
  const session = editor.session
  reloading.value = true
  try {
    const answer = unwrap(
      await api.POST('/api/jobs/draft', {
        body: { source_id: target.sourceId, preset_id: editor.presetId },
      }),
    )
    if (editor.session !== session || editor.job === null) return
    editor.set(`/${props.list}`, answer.job[props.list] ?? [])
  } catch (error) {
    // The API client has shown the problem.
    if (!(error instanceof ApiError)) throw error
  } finally {
    reloading.value = false
  }
}

/** The list's rarer actions. */
const moreItems = computed<MenuItem[]>(() => [
  {
    label: t('tracks.output.reload'),
    action: 'reload',
    disabled: inGroup.value || reloading.value,
    reason: inGroup.value ? t('tracks.output.reloadGroup') : undefined,
    command: () => void reload(),
  },
  {
    label: t('tracks.output.defaults'),
    action: 'defaults',
    command: () => defaults.open(props.list, defaultsTarget.value),
  },
])
const MORE_PT = {
  root: { id: `${id}-more` },
  // An item with a reason is named by its text, label and reason: PrimeVue's label alone would
  // leave out text that is on screen.
  item: (options: { context: { item: MenuItem } }) => ({
    'data-action': options.context.item.action as string,
    ...(options.context.item.reason ? { 'aria-label': undefined } : {}),
  }),
}
</script>

<template>
  <div ref="root" class="output-tracks" :data-list="list">
    <Section :title="title">
      <template #actions>
        <div
          v-if="selectable"
          class="output-tracks__selection"
          :class="{ 'output-tracks__selection--active': selected.length > 0 }"
          data-role="selection"
        >
          <div class="output-tracks__select-all">
            <Checkbox
              binary
              :input-id="`${id}-all`"
              :model-value="allSelected"
              :indeterminate="selected.length > 0 && !allSelected"
              data-select="all"
              @update:model-value="selectAll"
            />
            <label :for="`${id}-all`">{{ t('tracks.bulk.selectAll') }}</label>
          </div>
          <span class="output-tracks__selection-count" aria-live="polite">
            <template v-if="selected.length > 0">
              {{ t('tracks.bulk.selected', { count: selected.length }, selected.length) }}
            </template>
          </span>
          <template v-if="selected.length > 0">
            <Button
              size="small"
              outlined
              data-action="bulk-edit"
              aria-haspopup="dialog"
              :label="t('tracks.bulk.edit')"
              @click="bulkVisible = true"
            >
              <template #icon><PencilLine :size="16" aria-hidden="true" /></template>
            </Button>
            <Button
              v-tooltip.top="t('tracks.bulk.clear')"
              size="small"
              severity="secondary"
              text
              rounded
              data-action="bulk-clear"
              :aria-label="t('tracks.bulk.clear')"
              @click="clearSelection"
            >
              <template #icon><X :size="16" aria-hidden="true" /></template>
            </Button>
          </template>
        </div>
        <!-- Not every browser sends pointer events to a disabled button: the wrapper has the tooltip. -->
        <span
          v-tooltip.top="
            fixedList
              ? phone
                ? t('tracks.output.fileScopeHelpPhone')
                : t('tracks.output.fileScopeHelp')
              : undefined
          "
        >
          <Button
            size="small"
            severity="secondary"
            outlined
            data-action="add"
            :label="t('tracks.output.add')"
            :disabled="streams.length === 0 || fixedList"
            aria-haspopup="menu"
            :aria-controls="`${id}-add`"
            :aria-describedby="fixedList ? `${id}-file-scope` : undefined"
            @click="addMenu?.toggle($event)"
          >
            <template #icon><Plus :size="16" aria-hidden="true" /></template>
          </Button>
        </span>
        <Menu ref="addMenu" :pt="{ root: { id: `${id}-add` } }" :model="addItems" popup />
        <span
          v-if="list === 'subtitles'"
          v-tooltip.top="inGroup ? t('tracks.external.addGroup') : t('tracks.external.addHelp')"
        >
          <Button
            size="small"
            severity="secondary"
            outlined
            data-action="add-external"
            aria-haspopup="dialog"
            :label="t('tracks.external.add')"
            class="output-tracks__external"
            :loading="addingExternal === 'server'"
            :aria-disabled="inGroup || undefined"
            :aria-describedby="inGroup ? `${id}-external` : undefined"
            @click="addExternal('server', pickSubtitleFiles)"
          >
            <template #icon><FilePlus2 :size="16" aria-hidden="true" /></template>
          </Button>
          <span v-if="inGroup" :id="`${id}-external`" hidden>{{
            t('tracks.external.addGroup')
          }}</span>
        </span>
        <span
          v-if="list === 'subtitles' && canUpload"
          v-tooltip.top="inGroup ? t('tracks.external.addGroup') : t('tracks.external.uploadHelp')"
        >
          <Button
            size="small"
            severity="secondary"
            outlined
            data-action="upload-external"
            :label="t('tracks.external.upload')"
            class="output-tracks__external"
            :loading="addingExternal === 'device'"
            :aria-disabled="inGroup || undefined"
            :aria-describedby="inGroup ? `${id}-external` : undefined"
            @click="chooseDeviceFiles"
          >
            <template #icon><Upload :size="16" aria-hidden="true" /></template>
          </Button>
          <input
            ref="deviceFiles"
            type="file"
            multiple
            hidden
            :accept="deviceTypes"
            data-field="device-files"
            @change="sendDeviceFiles"
          />
        </span>
        <Button
          size="small"
          severity="secondary"
          text
          data-action="more"
          :label="t('tracks.output.more')"
          aria-haspopup="menu"
          :aria-expanded="moreOpen"
          :aria-controls="moreOpen ? `${id}-more` : undefined"
          @click="moreMenu?.toggle($event)"
        >
          <template #icon><Ellipsis :size="16" aria-hidden="true" /></template>
        </Button>
        <Menu
          ref="moreMenu"
          :model="moreItems"
          :pt="MORE_PT"
          popup
          @show="moreOpen = true"
          @hide="moreOpen = false"
        >
          <template #item="{ item, props: itemProps }">
            <a v-bind="itemProps.action" class="output-tracks__more-item">
              <span>{{ item.label }}</span>
              <small v-if="item.reason" class="output-tracks__more-reason">{{ item.reason }}</small>
            </a>
          </template>
        </Menu>
      </template>
      <p
        v-if="fixedList"
        :id="`${id}-file-scope`"
        class="output-tracks__note"
        data-role="file-scope"
      >
        {{ t('tracks.output.fileScope') }}
      </p>
      <!-- The add buttons' tooltip, for a finger: a tap on one opens its file browser. -->
      <p v-if="list === 'subtitles' && !inGroup" class="output-tracks__external-help">
        {{ t('tracks.external.addHelp') }}
      </p>
      <p v-if="list === 'subtitles' && !inGroup && canUpload" class="output-tracks__external-help">
        {{ t('tracks.external.uploadHelp') }}
      </p>
      <BulkEditDialog
        v-model:visible="bulkVisible"
        :list="list"
        :indexes="selected"
        @applied="onApplied"
        @closed="onBulkClosed"
      />
      <p v-if="rows.length === 0" class="output-tracks__empty" data-state="empty">
        {{ list === 'audio' ? t('tracks.output.noAudio') : t('tracks.output.noSubtitles') }}
      </p>
      <DataTable
        v-else
        class="output-tracks__table"
        :value="rows"
        data-key="index"
        :table-props="{ 'aria-label': title }"
        @row-reorder="onReorder"
      >
        <Column
          v-if="!fixedList"
          row-reorder
          body-class="output-tracks__handle"
          header-class="output-tracks__handle"
        >
          <template #header>
            <span class="rf-sr-only">{{ t('tracks.output.dragColumn') }}</span>
          </template>
        </Column>
        <Column
          v-if="selectable"
          body-class="output-tracks__select"
          header-class="output-tracks__select"
        >
          <template #header>
            <span class="rf-sr-only">{{ t('tracks.bulk.selectColumn') }}</span>
          </template>
          <template #body="{ data }">
            <div class="output-tracks__check">
              <Checkbox
                binary
                :model-value="selected.includes(data.index)"
                :ariaLabel="t('tracks.bulk.select', { n: data.index + 1 })"
                :data-select="data.index"
                @update:model-value="(on: boolean) => select(data.index, on)"
              />
            </div>
          </template>
        </Column>
        <Column body-class="output-tracks__editor">
          <template #header>
            <span class="rf-sr-only">{{ t('tracks.output.trackColumn') }}</span>
          </template>
          <template #body="{ data }">
            <AudioTrackRow
              v-if="list === 'audio'"
              :index="data.index"
              :count="rows.length"
              :track="data.track"
              :streams="audioStreams"
              @move="(to: number) => move(data.index, to)"
              @remove="remove(data.index)"
            />
            <SubtitleTrackRow
              v-else
              :index="data.index"
              :count="rows.length"
              :track="data.track"
              :streams="subtitleStreams"
              @move="(to: number) => move(data.index, to)"
              @remove="remove(data.index)"
            />
          </template>
        </Column>
      </DataTable>
    </Section>
  </div>
</template>

<style scoped>
/* Off in a group, yet focusable: a keyboard user reaches it and hears why it is off. */
.output-tracks__external[aria-disabled='true'] {
  cursor: default;
  border-color: color-mix(
    in srgb,
    var(--p-button-outlined-secondary-border-color) calc(var(--p-disabled-opacity) * 100%),
    transparent
  );
  background: transparent;
}

.output-tracks__external[aria-disabled='true'] > * {
  opacity: var(--p-disabled-opacity);
}

.output-tracks__external-help {
  display: none;
}

@media (pointer: coarse) {
  .output-tracks__external-help {
    display: block;
    margin: 0;
    color: var(--rf-color-text-muted);
    font-size: var(--rf-font-size-xs);
  }
}

/* The actions do not fit beside the title in a narrow panel: they go below it and wrap. */
.output-tracks :deep(.rf-section__header) {
  flex-wrap: wrap;
  row-gap: var(--rf-space-2);
}

.output-tracks :deep(.rf-section__title) {
  white-space: nowrap;
}

.output-tracks :deep(.rf-section__actions) {
  flex-wrap: wrap;
}

.output-tracks :deep(.rf-section__actions .p-button) {
  white-space: nowrap;
}

.output-tracks__empty,
.output-tracks__note {
  margin: 0;
  color: var(--rf-color-text-muted);
}

.output-tracks__note {
  margin-bottom: var(--rf-space-2);
  font-size: var(--rf-font-size-sm);
}

/* DataTable makes its header sticky with an inline style. */
.output-tracks__table :deep(thead) {
  position: absolute !important;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.output-tracks__table :deep(td) {
  vertical-align: top;
}

.output-tracks__table :deep(.output-tracks__editor) {
  width: 100%;
}

.output-tracks__table :deep(.output-tracks__select) {
  width: 2rem;
  padding-inline: var(--rf-space-1);
}

/* The handle and the check box stand beside the row's first control (its padding, the label
   row, the gap), centred on it as the row's number is. */
.output-tracks__table {
  --output-tracks-control-top: calc(
    var(--rf-space-2) + var(--rf-field-label-height) + var(--rf-space-1)
  );
}

.output-tracks__check {
  display: flex;
  align-items: center;
  height: var(--rf-control-height);
  margin-top: var(--output-tracks-control-top);
}

.output-tracks__table :deep(.output-tracks__handle .p-datatable-reorderable-row-handle) {
  display: block;
  margin-top: calc(var(--output-tracks-control-top) + (var(--rf-control-height) - 1rem) / 2);
}

/* In the header row, before the list's actions: the bulk buttons join it while tracks are
   selected. */
.output-tracks__selection {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
  margin-inline-end: var(--rf-space-3);
}

.output-tracks__select-all {
  display: flex;
  align-items: center;
  gap: var(--rf-space-2);
  font-size: var(--rf-font-size-sm);
  white-space: nowrap;
}

.output-tracks__selection-count {
  font-size: var(--rf-font-size-sm);
  font-weight: var(--rf-font-weight-medium);
  white-space: nowrap;
}

.output-tracks__more-item {
  display: grid;
}

.output-tracks__more-reason {
  max-width: 18rem;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.output-tracks__table :deep(.output-tracks__handle) {
  width: 2rem;
  padding-inline: var(--rf-space-1);
  cursor: grab;
}

/* A phone: a row is a block of the whole width. The handle and the check box lie on its first
   line, before the track's number. */
:root[data-layout='phone']
  .output-tracks__table
  :deep(:is(table, tbody, tr, .output-tracks__editor)) {
  display: block;
}

:root[data-layout='phone'] .output-tracks__table :deep(tr) {
  --output-tracks-lead: calc(var(--output-tracks-handle, 0rem) + var(--output-tracks-check, 0rem));

  position: relative;
}

:root[data-layout='phone'] .output-tracks__table :deep(tr:has(> .output-tracks__handle)) {
  --output-tracks-handle: 2rem;
}

:root[data-layout='phone'] .output-tracks__table :deep(tr:has(> .output-tracks__select)) {
  --output-tracks-check: 2rem;
}

:root[data-layout='phone']
  .output-tracks__table
  :deep(td:is(.output-tracks__handle, .output-tracks__select)) {
  position: absolute;
  top: var(--rf-space-2);
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  height: max(var(--rf-control-height), var(--rf-touch-target));
  padding-block: 0;
  border: 0;
}

:root[data-layout='phone'] .output-tracks__table :deep(td.output-tracks__select) {
  left: var(--output-tracks-handle, 0rem);
}

:root[data-layout='phone'] .output-tracks__table :deep(td.output-tracks__editor) {
  padding: 0 var(--rf-space-2);
}

:root[data-layout='phone'] .output-tracks__check {
  margin-top: 0;
}

:root[data-layout='phone']
  .output-tracks__table
  :deep(.output-tracks__handle .p-datatable-reorderable-row-handle) {
  margin-top: 0;
}
</style>
