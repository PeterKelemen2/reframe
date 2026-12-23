<script setup lang="ts">
// Above the tabs: the edited group (its file count, the shown file, the scope, its actions), or
// a slim line while a file of a group is open as one job. Nothing otherwise.
import { Ellipsis, LoaderCircle } from '@lucide/vue'
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import type { MenuItem } from 'primevue/menuitem'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { apiQuiet, ApiError, unwrap } from '@/api/client'
import HelpButton from '@/components/base/HelpButton.vue'
import { vTooltip } from '@/components/base/tooltip'
import PresetNameDialog, {
  type PresetDetailsInput,
} from '@/components/presets/PresetNameDialog.vue'
import { focusFirstIn, focusLost } from '@/components/shell/focus'
import { type PanelItem, panelItems } from '@/components/sources/panel'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { useQueueGroup } from '@/composables/useQueueGroup'
import { type GroupScope, useEditorStore } from '@/stores/editor'
import { usePresetsStore } from '@/stores/presets'
import { useSourcesStore } from '@/stores/sources'
import { useToastStore } from '@/stores/toasts'
import { useUiStore } from '@/stores/ui'

import ApplyToGroupDialog from './ApplyToGroupDialog.vue'

type GroupItem = Extract<PanelItem, { kind: 'group' }>

const { t } = useI18n()
const phone = usePhoneLayout()
const editor = useEditorStore()
const sources = useSourcesStore()
const presets = usePresetsStore()
const toasts = useToastStore()
const ui = useUiStore()
const { detection, cancelDetection } = useQueueGroup()
const id = useId()

const root = useTemplateRef<HTMLElement>('root')
const moreMenu = useTemplateRef<InstanceType<typeof Menu>>('moreMenu')
const moreOpen = ref(false)
const applyOpen = ref(false)
const saveOpen = ref(false)

const groups = computed(() =>
  panelItems(sources.entries, sources.grouping).filter(
    (item): item is GroupItem => item.kind === 'group',
  ),
)

const groupTarget = computed(() => (editor.target?.kind === 'group' ? editor.target : null))

/** The edited group, labelled as the sources panel labels it. */
const edited = computed<GroupItem | null>(() => {
  const target = groupTarget.value
  if (target === null) return null
  return groups.value.find((item) => item.group.id === target.groupId) ?? null
})

/** The group of the file open as one job. */
const memberOf = computed<GroupItem | null>(() => {
  const target = editor.target
  if (target?.kind !== 'job') return null
  return (
    groups.value.find((item) => item.rows.some((row) => row.entry.id === target.sourceId)) ?? null
  )
})

const shownLabel = computed(
  () => edited.value?.rows.find((row) => row.entry.id === groupTarget.value?.sourceId)?.label ?? '',
)

const fileOptions = computed(() =>
  (edited.value?.rows ?? []).map((row) => ({ label: row.label, value: row.entry.id })),
)

const scopeOptions = computed(() => [
  { label: t('group.banner.scopeGroup'), shown: null, value: 'group' },
  {
    label: t('group.banner.scopeFile'),
    shown: t('group.banner.scopeFileShown', { label: shownLabel.value }),
    value: 'file',
  },
])

const helpTerms = computed(() => {
  // The phone's banner shows no label on the scope: its terms are the two choices.
  const scope = phone.value ? 'Phone' : ''
  return [
    { term: t('group.help.shownTerm'), text: t('group.help.shownText') },
    { term: t(`group.help.groupTerm${scope}`), text: t('group.help.groupText') },
    { term: t(`group.help.fileTerm${scope}`), text: t('group.help.fileText') },
    { term: t('group.help.checkTerm'), text: t('group.help.checkText') },
  ]
})

/** An `ApiError` was shown as a toast by the API client; anything else is a bug. */
async function quietly(action: () => Promise<unknown>): Promise<void> {
  try {
    await action()
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
  }
}

function showFile(sourceId: string): Promise<void> {
  return quietly(() => editor.showFile(sourceId))
}

// The switch shows the scope asked for while the editor asks where edits go, and the scope the
// group has after the answer (a cancel keeps the old one).
const scopeShown = ref<GroupScope>('group')
watch(
  () => groupTarget.value?.scope,
  (scope) => {
    if (scope !== undefined) scopeShown.value = scope
  },
  { immediate: true },
)

async function setScope(scope: GroupScope): Promise<void> {
  scopeShown.value = scope
  await quietly(() => editor.setScope(scope))
  scopeShown.value = groupTarget.value?.scope ?? scope
}

function closeGroup(): Promise<void> {
  return quietly(() => editor.closeGroup())
}

/** The group's rarer actions. */
const moreItems = computed<MenuItem[]>(() => [
  {
    label: t('group.actions.saveAsPreset'),
    action: 'save-as-preset',
    command: () => {
      saveOpen.value = true
    },
  },
  { label: t('group.actions.close'), action: 'close-group', command: () => void closeGroup() },
])
const MORE_PT = {
  root: { id: `${id}-more` },
  item: (options: { context: { item: MenuItem } }) => ({
    'data-action': options.context.item.action as string,
  }),
}

const saveInitial: PresetDetailsInput = { name: '', category: 'Custom', description: '' }

/** The template alone becomes the preset: an override belongs to its file. */
async function saveAsPreset(details: PresetDetailsInput): Promise<void> {
  const target = groupTarget.value
  if (target === null) return
  const saved = unwrap(
    await apiQuiet.POST('/api/batch/save-preset', {
      body: { template: target.template, ...details },
    }),
  )
  toasts.push({
    severity: 'success',
    summary: t('group.preset.saved', { name: saved.name }),
    life: 5000,
  })
  await quietly(async () => {
    await presets.load()
    const now = editor.target
    if (now?.kind === 'group' && now.groupId === target.groupId) {
      await editor.applyPreset(saved.id)
    }
  })
}

function focusIn(selector: string): void {
  if (focusLost()) root.value?.querySelector<HTMLElement>(selector)?.focus()
}

// *Try again* leaves with its error line once the group is checked.
watch(
  () => editor.matrixError,
  async (error) => {
    if (error !== null) return
    await nextTick()
    focusIn('[data-action=check-group]')
  },
)

// *Cancel* leaves with the detection: the focus goes to the status bar's add.
watch(
  () => detection.value === null,
  async (ended) => {
    if (!ended) return
    await nextTick()
    if (focusLost()) document.querySelector<HTMLElement>('.status-bar__add')?.focus()
  },
)

// The control that was used may leave with its banner (*Close group*).
const mode = computed(() => (edited.value ? 'group' : memberOf.value ? 'member' : null))
watch(mode, async () => {
  await nextTick()
  if (focusLost()) focusFirstIn(root.value)
})

/** The detection takes the banner's place while it runs, so the tabs below do not move. */
const detectingOver = computed(() => detection.value !== null && mode.value !== null)
</script>

<template>
  <div
    ref="root"
    class="group-banner-root"
    :class="{ 'group-banner-root--detecting': detectingOver }"
  >
    <div
      v-if="edited && groupTarget"
      class="group-banner"
      :inert="detectingOver || undefined"
      role="region"
      :aria-label="t('group.banner.label')"
      data-state="group"
      :data-scope="groupTarget.scope"
    >
      <p class="rf-sr-only" data-field="title">
        {{
          t(
            'group.banner.editing',
            { name: edited.group.name, count: edited.rows.length, label: shownLabel },
            edited.rows.length,
          )
        }}
      </p>
      <div class="group-banner__identity">
        <span
          v-tooltip.bottom.touch="edited.group.name"
          class="group-banner__name"
          :title="edited.group.name"
          aria-hidden="true"
          >{{ edited.group.name }}</span
        >
        <span class="group-banner__count" aria-hidden="true">{{
          t('group.banner.files', { count: edited.rows.length }, edited.rows.length)
        }}</span>
        <span :id="`${id}-shown`" class="group-banner__label">{{ t('group.banner.shown') }}</span>
        <Select
          class="group-banner__switcher"
          :model-value="groupTarget.sourceId"
          :options="fileOptions"
          option-label="label"
          option-value="value"
          :ariaLabelledby="`${id}-shown`"
          size="small"
          data-field="shown"
          @update:model-value="showFile"
        />
      </div>
      <div class="group-banner__controls">
        <span class="group-banner__field">
          <span :id="`${id}-scope`" class="group-banner__label">{{ t('group.banner.scope') }}</span>
          <SelectButton
            :model-value="scopeShown"
            :options="scopeOptions"
            option-label="label"
            option-value="value"
            :allow-empty="false"
            :ariaLabelledby="`${id}-scope`"
            size="small"
            data-field="scope"
            @update:model-value="setScope"
          >
            <template #option="{ option }">
              {{ option.label
              }}<span v-if="option.shown" class="group-banner__scope-shown">{{
                ` ${option.shown}`
              }}</span>
            </template>
          </SelectButton>
          <HelpButton :label="t('group.help.label')" :terms="helpTerms" data-action="group-help" />
        </span>
      </div>
      <div class="group-banner__actions">
        <Button
          size="small"
          outlined
          :label="t('group.actions.check')"
          data-action="check-group"
          @click="ui.openMatrix()"
        />
        <Button
          size="small"
          severity="secondary"
          text
          class="group-banner__more"
          :label="t('group.actions.more')"
          :aria-label="t('group.actions.moreLabel')"
          data-action="group-more"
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
        />
      </div>
      <div v-if="editor.matrixError !== null" class="group-banner__error" data-state="matrix-error">
        <span role="alert">{{
          t('group.banner.matrixError', { reason: editor.matrixError })
        }}</span>
        <Button
          size="small"
          severity="secondary"
          text
          :label="t('group.banner.retry')"
          data-action="retry-matrix"
          @click="editor.retryMatrix()"
        />
      </div>
    </div>
    <div
      v-else-if="memberOf"
      class="group-banner group-banner--slim"
      :inert="detectingOver || undefined"
      data-state="member"
    >
      <span class="group-banner__title" data-field="title">{{
        t('group.banner.inGroup', { name: memberOf.group.name })
      }}</span>
      <div class="group-banner__actions">
        <Button
          size="small"
          outlined
          :label="t('group.actions.applyToGroup')"
          data-action="apply-to-group"
          @click="applyOpen = true"
        />
      </div>
      <ApplyToGroupDialog
        v-model:visible="applyOpen"
        :group-id="memberOf.group.id"
        :group-name="memberOf.group.name"
        @closed="focusIn('[data-action=apply-to-group]')"
      />
    </div>
    <!-- A group queued while it is not the edited one detects its crop too. -->
    <div v-if="detection" class="group-banner__detection" data-state="detecting-crop">
      <LoaderCircle class="group-banner__spin" :size="16" aria-hidden="true" />
      <span role="status" data-field="detection">{{ detection.message }}</span>
      <Button
        size="small"
        severity="secondary"
        text
        :label="t('group.banner.cancelDetection')"
        :aria-label="t('group.banner.cancelDetectionLabel')"
        data-action="cancel-detection"
        @click="cancelDetection"
      />
    </div>
    <PresetNameDialog
      v-model:visible="saveOpen"
      :title="t('group.preset.title')"
      :submit-label="t('group.preset.save')"
      :initial="saveInitial"
      :save="saveAsPreset"
      @closed="focusIn('[data-action=group-more]')"
    />
  </div>
</template>

<style scoped>
.group-banner__spin {
  animation: group-banner-spin 1s linear infinite;
}

@keyframes group-banner-spin {
  to {
    transform: rotate(360deg);
  }
}

.group-banner-root {
  position: relative;
  container-type: inline-size;
}

/* One row of a fixed height, so that the tabs below it stay in place on every tab. */
.group-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2) var(--rf-space-4);
  min-height: 3rem;
  padding: var(--rf-space-1) var(--rf-space-4);
  border-bottom: 1px solid var(--rf-color-border);
  /* The whole band tinted, a step past the open file's row: in dark the plain selection tint is
     barely off the panel. */
  background: var(--p-highlight-focus-background);
}

/* The group's name gives way first; the controls and actions keep their size. */
@container (width >= 56rem) {
  .group-banner[data-state='group'] {
    display: grid;
    grid-template-columns: minmax(0, max-content) max-content 1fr;
  }

  .group-banner[data-state='group'] .group-banner__actions {
    flex-wrap: nowrap;
    justify-self: end;
  }

  .group-banner__error {
    grid-column: 1 / -1;
  }
}

/* Under 56rem the banner keeps one row: what the panel beside it already says gives way (the
   file count, the shown file in the scope, the switcher's label), More keeps only its icon, and
   the name truncates last. */
@container (width < 56rem) {
  .group-banner__count,
  .group-banner__scope-shown,
  .group-banner__more :deep(.p-button-label) {
    display: none;
  }

  /* The switcher keeps its name for a screen reader; beside the group's name it reads alone. */
  .group-banner__identity > .group-banner__label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}

@container (40rem <= width < 56rem) {
  .group-banner[data-state='group'],
  .group-banner[data-state='group'] :is(.group-banner__controls, .group-banner__actions) {
    flex-wrap: nowrap;
  }

  .group-banner[data-state='group'] :is(.group-banner__controls, .group-banner__actions) {
    flex: none;
  }
}

.group-banner__identity {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--rf-space-2);
  min-width: 0;
}

.group-banner__name {
  overflow: hidden;
  font-size: var(--rf-text-subheading);
  font-weight: var(--rf-font-weight-bold);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-banner__count {
  flex: none;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  white-space: nowrap;
}

.group-banner__count::before {
  content: '·';
  margin-inline-end: var(--rf-space-2);
}

.group-banner__count::after {
  content: '·';
  margin-inline-start: var(--rf-space-2);
}

.group-banner__identity > .group-banner__label,
.group-banner__identity > .group-banner__switcher {
  flex: none;
}

/* Edits go to the shown file only: a mode, so a neutral tint with a full ink border. An outline,
   not a shadow: it stays in forced colours, where the tints go. */
.group-banner[data-scope='file'] {
  outline: 2px solid var(--p-status-busy-border-color);
  outline-offset: -2px;
  background: var(--p-status-busy-background);
}

.group-banner--slim {
  padding-block: var(--rf-space-1);
  background: var(--rf-color-surface);
}

.group-banner__title {
  margin: 0;
  font-size: var(--rf-text-subheading);
  font-weight: var(--rf-font-weight-bold);
}

.group-banner--slim .group-banner__title {
  color: var(--rf-color-text-muted);
  font-weight: normal;
}

.group-banner__controls,
.group-banner__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
}

.group-banner__controls {
  column-gap: var(--rf-space-4);
}

.group-banner__actions {
  margin-inline-start: auto;
}

.group-banner__actions .p-button {
  white-space: nowrap;
}

.group-banner__detection {
  display: flex;
  align-items: center;
  gap: var(--rf-space-2);
  padding: var(--rf-space-1) var(--rf-space-4);
  border-bottom: 1px solid var(--rf-color-border);
  color: var(--rf-color-text-muted);
}

.group-banner-root--detecting > .group-banner__detection {
  position: absolute;
  z-index: 1;
  inset: 0;
  background: var(--rf-color-surface);
}

.group-banner__error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
  color: var(--p-status-error-color);
}

/* A label wraps with its control, never to the end of the line above it. */
.group-banner__field {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-2);
}

.group-banner__label {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.group-banner__switcher {
  min-width: 5rem;
  max-width: 14rem;
}

:root[data-layout='phone'] .group-banner {
  gap: var(--rf-space-1) var(--rf-space-2);
  padding: var(--rf-space-1) var(--rf-space-3);
}

/* Its parts are items of the banner itself, so that the name can take a line of its own. */
:root[data-layout='phone'] .group-banner__identity {
  display: contents;
}

/* One row where it fits: else the actions go below before the name is cut to a few letters. Never
   the wide desktop's grid, whose columns do not count the identity's parts. */
:root[data-layout='phone'] .group-banner[data-state='group'] {
  display: flex;
  flex-wrap: wrap;
}

:root[data-layout='phone'] .group-banner__name {
  flex: 1 1 0;
  min-width: 6rem;
  max-width: max-content;
}

:root[data-layout='phone'] .group-banner__error {
  order: 2;
  width: 100%;
}

/* The options say it: Group, This file only. */
:root[data-layout='phone'] .group-banner__field > .group-banner__label {
  position: absolute;
  overflow: hidden;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
}

:root[data-layout='phone'] .group-banner[data-state='group'] .group-banner__actions {
  flex: none;
  flex-wrap: nowrap;
}

:root[data-layout='phone'] .group-banner :is(.p-button, .p-togglebutton, .p-select) {
  min-height: max(2rem, var(--rf-touch-target));
}

:root[data-layout='phone'] .group-banner__more {
  min-width: max(2rem, var(--rf-touch-target));
}

:root[data-layout='phone'] .group-banner__switcher :deep(.p-select-label) {
  align-self: center;
}

:root[data-layout='phone'] .group-banner--slim .group-banner__title {
  font-size: var(--rf-font-size-sm);
}

/* Too narrow for the name beside the switcher and the actions. */
@container (width < 24rem) {
  :root[data-layout='phone'] .group-banner__name {
    flex-basis: 100%;
    max-width: 100%;
  }
}

@container (width < 40rem) {
  :root[data-layout='phone'] .group-banner__controls {
    order: 1;
    width: 100%;
  }

  :root[data-layout='phone'] .group-banner__field {
    width: 100%;
  }

  :root[data-layout='phone'] .group-banner__field > .p-selectbutton {
    display: grid;
    flex: 1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
