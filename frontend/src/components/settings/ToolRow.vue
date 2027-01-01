<script setup lang="ts">
import { Info } from '@lucide/vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { ValidationIssue } from '@/api/types'
import Field from '@/components/base/Field.vue'
import StatusDot from '@/components/base/StatusDot.vue'
import { focusLost } from '@/components/shell/focus'
import { formatList } from '@/components/shell/format'
import { useSettingsStore } from '@/stores/settings'
import { useSystemStore } from '@/stores/system'

import {
  originText,
  resetOps,
  setByEnvironment,
  TOOL_NAMES,
  type ToolInfo,
  toolTone,
} from './tools'
import { useBundledTools } from './useBundledTools'
import { readPointer, useSetting } from './useSetting'

const props = defineProps<{
  tool: ToolInfo
  /** `web`: the server refuses a tool path from a client; removing one is allowed. */
  mode: 'web' | 'desktop'
  /** The server's settings are read-only. */
  locked: boolean
}>()

const { t, locale } = useI18n()
const settings = useSettingsStore()
const system = useSystemStore()

const pointer = `/tools/${props.tool.name}`
const override = useSetting<string | null>(pointer)

const byEnvironment = computed(() => setByEnvironment(props.tool))
const editable = computed(() => props.mode === 'desktop' && !byEnvironment.value && !props.locked)
/** The path the settings hold now (not a refused one). */
const saved = computed(() => {
  const value = readPointer(settings.settings, pointer)
  return typeof value === 'string' && value.trim() !== '' ? value : null
})

const draft = ref(saved.value ?? '')
/** The user is setting a first path, which is not saved yet. */
const editing = ref(false)
// A change from elsewhere (another front end, *Use bundled*) shows unless the user is typing.
watch(saved, (now, before) => {
  if (draft.value === (before ?? '')) draft.value = now ?? ''
  editing.value = now === null && draft.value !== ''
})
const fieldShown = computed(() => !byEnvironment.value && (saved.value !== null || editing.value))
const canSet = computed(() => props.mode === 'desktop' && !byEnvironment.value && !fieldShown.value)
const root = useTemplateRef<HTMLElement>('root')
const setButton = useTemplateRef<{ $el: HTMLElement }>('setButton')

async function startEditing(): Promise<void> {
  editing.value = true
  await nextTick()
  root.value?.querySelector('input')?.focus()
}

function cancelEditing(): void {
  editing.value = false
  draft.value = ''
  outcome.value = null
  override.forget()
}

// The field goes away with the button that had the focus.
watch(fieldShown, async (now) => {
  await nextTick()
  if (!now && focusLost()) setButton.value?.$el.focus()
})

const bundled = useBundledTools()
const bundledIssues = shallowRef<ValidationIssue[]>([])
/**
 * With a bundled build the reset is *Use bundled*, for both tools: an ffprobe path left
 * behind would still win over the bundled ffprobe.
 */
const canUseBundled = computed(
  () => props.tool.bundled && !byEnvironment.value && saved.value !== null,
)
/** The other tool, when *Use bundled* removes its Settings path too. */
const alsoReset = computed(() =>
  canUseBundled.value
    ? TOOL_NAMES.filter(
        (name) => name !== props.tool.name && resetOps([name], settings.settings?.tools).length > 0,
      )
    : [],
)
const alsoResetNote = computed(() =>
  t('settings.tools.useBundledAlso', { tools: formatList(alsoReset.value, locale.value, 'and') }),
)
const fieldIssues = computed(() => [...override.issues.value, ...bundledIssues.value])

interface Outcome {
  ok: boolean
  text: string
  /** The test saved a path that does not work: what to put back (`null`: automatic). */
  previous: { value: string | null } | null
}
const outcome = shallowRef<Outcome | null>(null)
const testing = ref(false)

function statusText(status: ToolInfo['status']): string {
  switch (status) {
    case 'found':
      return t('settings.tools.status.found')
    case 'missing':
      return t('settings.tools.status.missing')
    case 'too_old':
      return t('settings.tools.status.tooOld')
    case 'broken':
      return t('settings.tools.status.broken')
  }
}
const statusLabel = computed(() => statusText(props.tool.status))

const originLabel = computed(() => originText(props.tool, t))
const reason = computed(() => props.tool.reason ?? null)

const note = computed(() => {
  const variable = props.tool.env_var ?? ''
  if (byEnvironment.value) return t('settings.tools.envNote', { variable })
  if (props.mode === 'web') return t('settings.tools.webNote', { variable })
  return null
})

/** The API client has shown a failed re-scan as a toast. */
async function rescan(): Promise<boolean> {
  try {
    await system.rescanTools()
    return true
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
    return false
  }
}

function result(previous: string | null, changed: boolean): Outcome | null {
  const now = system.info?.tools[props.tool.name]
  if (now === undefined) return null
  const ok = now.status === 'found'
  const text = ok
    ? now.version
      ? t('settings.tools.testOk', { version: now.version })
      : t('settings.tools.testOkNoVersion')
    : t('settings.tools.testFailed', { reason: now.reason ?? statusText(now.status) })
  return { ok, text, previous: changed && !ok ? { value: previous } : null }
}

/**
 * The server cannot test a path without using it: a changed path is saved, the tools are
 * found again, and a path that does not work can be put back.
 */
async function test(): Promise<void> {
  if (testing.value) return
  testing.value = true
  outcome.value = null
  try {
    const previous = saved.value
    const wanted = draft.value.trim() === '' ? null : draft.value.trim()
    const changed = editable.value && wanted !== previous
    if (changed && !(await override.save(wanted))) return
    if (!(await rescan())) return
    outcome.value = result(previous, changed)
  } finally {
    testing.value = false
  }
}

async function putBack(previous: string | null): Promise<void> {
  testing.value = true
  try {
    if (!(await override.save(previous))) return
    draft.value = previous ?? ''
    outcome.value = null
    if (await rescan()) outcome.value = result(previous, false)
  } finally {
    testing.value = false
  }
}

async function useBundled(): Promise<void> {
  testing.value = true
  outcome.value = null
  bundledIssues.value = []
  try {
    bundledIssues.value = await bundled.use(props.tool.name)
    if (bundledIssues.value.length === 0) draft.value = ''
  } finally {
    testing.value = false
  }
}

async function remove(): Promise<void> {
  testing.value = true
  outcome.value = null
  bundledIssues.value = []
  try {
    if (!(await override.save(null))) return
    draft.value = ''
    await rescan()
  } finally {
    testing.value = false
  }
}
</script>

<template>
  <div ref="root" class="tool-row" :data-tool="tool.name">
    <div class="tool-row__main">
      <div class="tool-row__about">
        <div class="tool-row__head">
          <h4 class="tool-row__name">{{ tool.name }}</h4>
          <span v-if="tool.version" class="rf-mono tool-row__fact" data-field="version">{{
            tool.version
          }}</span>
          <StatusDot
            class="tool-row__status"
            :tone="toolTone(tool)"
            :label="statusLabel"
            show-label
          />
        </div>
        <div class="tool-row__fact">
          <span data-field="origin">{{ originLabel }}</span>
          <span v-if="tool.next_to_ffmpeg">{{ ` ${t('settings.tools.nextToFfmpeg')}` }}</span>
          <template v-if="tool.path && tool.path !== saved">
            · <code data-field="path">{{ tool.path }}</code></template
          >
        </div>
      </div>
      <Button
        v-if="canSet"
        ref="setButton"
        :label="t('settings.tools.setPath')"
        :aria-label="t('settings.tools.setPathOf', { tool: tool.name })"
        severity="secondary"
        outlined
        size="small"
        :disabled="locked"
        data-action="set-path"
        @click="startEditing"
      />
    </div>
    <p v-if="reason" class="tool-row__reason" data-field="reason">{{ reason }}</p>

    <Field v-if="fieldShown" :label="t('settings.tools.override')" :issues="fieldIssues" stacked>
      <template #default="{ id, invalid }">
        <div class="tool-row__override">
          <InputText
            :id="id"
            :model-value="draft"
            :readonly="!editable"
            :invalid="invalid"
            :class="{ 'tool-row__input--readonly': !editable }"
            :placeholder="t('settings.tools.automatic')"
            :aria-label="t('settings.tools.overrideOf', { tool: tool.name })"
            fluid
            spellcheck="false"
            autocomplete="off"
            data-field="override"
            @update:model-value="draft = $event ?? ''"
            @keydown.enter.prevent="test"
          />
          <Button
            :label="t('settings.tools.test')"
            :aria-label="t('settings.tools.testTool', { tool: tool.name })"
            severity="secondary"
            outlined
            :loading="testing"
            data-action="test"
            @click="test"
          />
          <Button
            v-if="canUseBundled"
            :label="t('settings.tools.useBundledTool')"
            :aria-label="t('settings.tools.useBundledToolOf', { tool: tool.name })"
            severity="secondary"
            text
            :disabled="locked || testing || bundled.fetching.value"
            data-action="use-bundled"
            @click="useBundled"
          />
          <Button
            v-else-if="saved !== null && !byEnvironment"
            :label="t('settings.tools.removeOverride')"
            :aria-label="t('settings.tools.removeOverrideOf', { tool: tool.name })"
            severity="secondary"
            text
            :disabled="locked || testing"
            data-action="remove"
            @click="remove"
          />
          <Button
            v-else-if="saved === null"
            :label="t('settings.tools.cancelPath')"
            :aria-label="t('settings.tools.cancelPathOf', { tool: tool.name })"
            severity="secondary"
            text
            :disabled="testing"
            data-action="cancel-path"
            @click="cancelEditing"
          />
        </div>
      </template>
    </Field>
    <p v-if="alsoReset.length > 0" class="tool-row__note" data-field="bundled-note">
      {{ alsoResetNote }}
    </p>
    <p v-if="note" class="tool-row__note tool-row__note--how" data-field="note">
      <Info class="tool-row__note-icon" :size="16" aria-hidden="true" />
      <span>{{ note }}</span>
    </p>

    <div
      v-if="outcome"
      class="tool-row__outcome"
      :class="outcome.ok ? 'tool-row__outcome--ok' : 'tool-row__outcome--error'"
      role="status"
      data-field="outcome"
    >
      <span>{{ outcome.text }}</span>
      <Button
        v-if="outcome.previous"
        :label="
          outcome.previous.value
            ? t('settings.tools.putBack', { path: outcome.previous.value })
            : t('settings.tools.putBackAutomatic')
        "
        size="small"
        :disabled="locked"
        data-action="put-back"
        @click="putBack(outcome.previous.value)"
      />
    </div>
  </div>
</template>

<style scoped>
.tool-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--rf-space-2);
  padding: var(--rf-space-3) var(--rf-space-4);
}

.tool-row + .tool-row {
  border-top: 1px solid var(--rf-color-border);
}

.tool-row__main {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2) var(--rf-space-4);
}

.tool-row__about {
  flex: 1 1 16rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.tool-row__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--rf-space-3);
}

.tool-row__fact,
.tool-row__status {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.tool-row__name {
  margin: 0;
  font-family: var(--rf-font-mono);
  font-size: var(--rf-font-size-md);
}

.tool-row__note {
  color: var(--rf-color-text-muted);
}

.tool-row__note,
.tool-row__reason {
  margin: 0;
  font-size: var(--rf-font-size-sm);
  overflow-wrap: anywhere;
}

.tool-row__note--how {
  display: flex;
  gap: var(--rf-space-2);
  margin-top: var(--rf-space-2);
}

.tool-row__note-icon {
  flex: none;
  margin-top: 0.15em;
}

.tool-row__override {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

.tool-row__override > :first-child {
  flex: 1 1 14rem;
  min-width: 0;
}

/* *Put back* carries a path. */
.tool-row__outcome :deep(.p-button) {
  max-width: 100%;
  overflow-wrap: anywhere;
}

/* Read-only, not disabled: its text keeps the contrast of text (muted on this fill is 4:1 in dark). */
.tool-row__input--readonly {
  background: var(--p-inputtext-disabled-background);
}

.tool-row__outcome {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-3);
  font-size: var(--rf-font-size-sm);
}

.tool-row__outcome--ok {
  color: var(--p-status-ok-color);
}

.tool-row__outcome--error {
  color: var(--p-status-error-color);
}
</style>
