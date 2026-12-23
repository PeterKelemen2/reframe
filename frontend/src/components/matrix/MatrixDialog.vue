<script setup lang="ts">
import { Check, CircleX, LoaderCircle, Plus } from '@lucide/vue'
import { useEventListener } from '@vueuse/core'
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { bySeverity, SEVERITY_ICON, useSeverityLabel } from '@/components/base/severity'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { focusLost } from '@/components/shell/focus'
import { useQueueActions } from '@/composables/useQueueActions'
import { useQueueGroup } from '@/composables/useQueueGroup'
import { useEditorStore } from '@/stores/editor'
import { useSourcesStore } from '@/stores/sources'
import { useUiStore } from '@/stores/ui'

import { differencesFrom, entryTracks, rowLabels } from './matrix'
import QueueGroupDialog from './QueueGroupDialog.vue'
import ResolutionMatrix from './ResolutionMatrix.vue'

/** The edited group's resolution matrix, open while `ui.matrixOpen`; its footer queues the group. */
const { t } = useI18n()
const severityLabel = useSeverityLabel()
const editor = useEditorStore()
const sources = useSourcesStore()
const ui = useUiStore()
const router = useRouter()
const { addLabel, queued, queuedLabel, canAdd, busy } = useQueueActions()
const { queueGroup, detection, cancelDetection } = useQueueGroup()

/** The status bar's queued state: everything is in the queue with these settings. */
const isQueued = computed(() => queued.value !== null && !busy.value)

/**
 * The files without errors, split by whether their tracks match the shown file's; `null` when
 * they all match or none does, and one button queues them all.
 */
const split = computed(() => {
  const resolution = editor.resolution
  const target = editor.target
  if (resolution === null || target?.kind !== 'group') return null
  const all = resolution.rows ?? []
  const shownPath =
    sources.entries.find((entry) => entry.id === target.sourceId)?.path ??
    resolution.group?.representative ??
    null
  const shownIndex = all.findIndex((row) => row.path === shownPath)
  if (shownIndex < 0) return null
  const differs = differencesFrom(
    all,
    resolution.columns ?? [],
    shownPath,
    entryTracks(sources.entries),
  )
  const valid = all.filter((row) => row.status !== 'error')
  const matching = valid.filter((row) => !differs.has(row.path)).length
  if (matching === 0 || matching === valid.length) return null
  const shown = rowLabels(all, resolution.group?.members ?? [])[shownIndex] ?? ''
  return { shown, matching, valid: valid.length }
})

// The user has just looked at every file: the files that differ from the shown one are not
// asked about again. When some differ, the safe choice leads: the matching files go in and the
// others wait to be set up. A toast says what went in, with Undo, as from the status bar.
async function queue(matching = false): Promise<void> {
  const target = editor.target
  if (isQueued.value) {
    close()
    await router.push({ name: 'queue' })
    return
  }
  if (target?.kind !== 'group') return
  if (await queueGroup(target.groupId, { reviewed: true, matching })) {
    queuedHere = true
    close()
  }
}

let queuedHere = false

/** After a queue from here, the status bar's add, which now says so, takes the focus. */
function afterHide(): void {
  const queuedNow = queuedHere
  queuedHere = false
  if (queuedNow && focusLost()) document.querySelector<HTMLElement>('.status-bar__add')?.focus()
}

const problemsOnly = ref(false)
const maximized = ref(false)

const title = computed(() => {
  const name = editor.resolution?.group?.name
  return name ? t('matrix.title', { name }) : t('matrix.titleNoName')
})
const batchIssues = computed(() => bySeverity(editor.resolution?.issues ?? []))
const status = computed(() => {
  if (!editor.resolving) return ''
  return editor.resolution ? t('matrix.resolving') : t('matrix.loading')
})

// The matrix of an older template is only looked at: a pick there would name another rule.
const outdated = computed(() => editor.matrixError !== null && editor.resolution !== null)
watch(outdated, async (now) => {
  await nextTick()
  const active = document.activeElement
  if (now && (active === document.body || active?.closest('.matrix') != null))
    document.querySelector<HTMLElement>('.matrix-dialog [data-role="retry"]')?.focus()
})

function close(): void {
  ui.matrixOpen = false
}

const FIRST_FOCUS_WAIT = 3000

/** The user has pressed a key or a button in the dialog since it opened. */
let touched = false
function touch(): void {
  touched = true
}
watch(
  () => ui.matrixOpen,
  () => (touched = false),
)

/**
 * The dialog gives its first focus as it finishes opening, often before the table has drawn its
 * rows, and then picks its Maximize button, or *Problems only* while there is no matrix yet: the
 * row's button takes the focus once it is drawn, unless the user has moved it.
 */
function focusFirstRow(): void {
  const started = performance.now()
  const look = (): void => {
    const root = document.querySelector('.matrix-dialog')
    if (!ui.matrixOpen || root === null) return
    const active = document.activeElement
    const given =
      active === null ||
      !root.contains(active) ||
      active.closest('.matrix-dialog .p-dialog-header') !== null ||
      active.id === 'matrix-problems-only'
    if (touched || !given) return
    const row = root.querySelector<HTMLElement>('.matrix [autofocus]')
    if (row !== null) row.focus({ focusVisible: true })
    else if (performance.now() - started < FIRST_FOCUS_WAIT) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

// The popovers in the matrix live outside the dialog: Escape there closes only the popover.
function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape' && !event.defaultPrevented) close()
}

// A click on text in the dialog leaves the focus nowhere, so the key never reaches the dialog.
useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  const lost = event.target === document.body || event.target === document.documentElement
  if (event.key !== 'Escape' || !lost || !ui.matrixOpen) return
  const top = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1)
  if (top?.classList.contains('matrix-dialog')) close()
})
</script>

<template>
  <Dialog
    :visible="ui.matrixOpen"
    modal
    maximizable
    :header="title"
    class="matrix-dialog rf-dialog-full"
    :style="{
      width: 'min(96rem, calc(100vw - 2rem))',
      height: 'min(56rem, calc(100dvh - 2rem))',
    }"
    :draggable="false"
    :close-on-escape="false"
    :maximize-button-props="{
      severity: 'secondary',
      text: true,
      rounded: true,
      'aria-label': maximized ? t('matrix.restore') : t('matrix.maximize'),
    }"
    :pt="{
      root: { onKeydown: onKey, onKeydownCapture: touch, onPointerdownCapture: touch },
      content: { class: 'matrix-dialog__content' },
    }"
    @update:visible="close"
    @show="focusFirstRow"
    @after-hide="afterHide"
    @maximize="maximized = true"
    @unmaximize="maximized = false"
  >
    <div class="matrix-dialog__bar">
      <span v-if="editor.resolution" data-role="count">
        {{ t('matrix.files', (editor.resolution.rows ?? []).length) }}
      </span>
      <span class="matrix-dialog__resolving" role="status">
        <LoaderCircle v-if="status" class="matrix-dialog__spin" :size="14" aria-hidden="true" />{{
          status
        }}
      </span>
      <label class="matrix-dialog__filter">
        <Checkbox
          v-model="problemsOnly"
          binary
          input-id="matrix-problems-only"
          :pt="{ input: { autofocus: editor.resolution === null || undefined } }"
        />
        <span>{{ t('matrix.problemsOnly') }}</span>
      </label>
    </div>
    <div v-if="editor.matrixError !== null" class="matrix-dialog__failure">
      <CircleX :size="16" aria-hidden="true" />
      <p role="alert">
        {{ t('matrix.failed', { reason: editor.matrixError }) }}
        {{ editor.resolution ? t('matrix.outdated') : t('matrix.none') }}
      </p>
      <Button
        :label="t('matrix.retry')"
        size="small"
        severity="secondary"
        outlined
        :loading="editor.resolving"
        data-role="retry"
        @click="editor.retryMatrix()"
      />
    </div>
    <section
      v-if="batchIssues.length > 0"
      class="matrix-dialog__issues"
      :aria-label="t('matrix.batchIssues')"
    >
      <p v-for="(issue, index) in batchIssues" :key="index" :data-severity="issue.severity">
        <component :is="SEVERITY_ICON[issue.severity]" :size="16" aria-hidden="true" />
        <span class="rf-sr-only">{{ severityLabel(issue.severity) }}: </span>
        {{ issue.message }}
      </p>
    </section>
    <div
      v-if="editor.resolution"
      class="matrix-dialog__matrix"
      :class="{ 'matrix-dialog__matrix--outdated': outdated }"
      :inert="outdated || undefined"
      :data-state="outdated ? 'outdated' : undefined"
    >
      <ResolutionMatrix
        :resolution="editor.resolution"
        :problems-only="problemsOnly"
        :focus="ui.matrixFocus"
      />
    </div>
    <template #footer>
      <div class="matrix-dialog__footer">
        <p class="matrix-dialog__detection" :data-state="detection ? 'detecting-crop' : undefined">
          <LoaderCircle
            v-if="detection"
            class="matrix-dialog__spin"
            :size="14"
            aria-hidden="true"
          />
          <span role="status" data-field="detection">{{ detection?.message ?? '' }}</span>
          <Button
            v-if="detection"
            :label="t('group.banner.cancelDetection')"
            :aria-label="t('group.banner.cancelDetectionLabel')"
            size="small"
            severity="secondary"
            text
            data-action="cancel-detection"
            @click="cancelDetection"
          />
        </p>
        <template v-if="split && !isQueued">
          <FocusSafeButton
            class="matrix-dialog__queue"
            :label="t('matrix.queueAll', { n: split.valid })"
            severity="secondary"
            outlined
            :disabled="!canAdd"
            :aria-busy="busy || undefined"
            data-action="queue"
            @click="queue()"
          />
          <FocusSafeButton
            class="matrix-dialog__queue"
            :label="t('matrix.queue.dialog.matching', { n: split.matching, label: split.shown })"
            :disabled="!canAdd"
            :aria-busy="busy || undefined"
            data-action="queue-matching"
            @click="queue(true)"
          >
            <template #icon>
              <LoaderCircle v-if="busy" class="matrix-dialog__spin" :size="16" aria-hidden="true" />
              <Plus v-else :size="16" aria-hidden="true" />
            </template>
          </FocusSafeButton>
        </template>
        <FocusSafeButton
          v-else
          class="matrix-dialog__queue"
          :label="isQueued ? queuedLabel : addLabel"
          :severity="isQueued ? 'secondary' : undefined"
          :outlined="isQueued"
          :disabled="!isQueued && !canAdd"
          :aria-busy="busy || undefined"
          :data-state="isQueued ? 'queued' : undefined"
          data-action="queue"
          @click="queue()"
        >
          <template #icon>
            <LoaderCircle v-if="busy" class="matrix-dialog__spin" :size="16" aria-hidden="true" />
            <Check v-else-if="isQueued" :size="16" aria-hidden="true" />
            <Plus v-else :size="16" aria-hidden="true" />
          </template>
        </FocusSafeButton>
      </div>
    </template>
  </Dialog>
  <QueueGroupDialog />
</template>

<style scoped>
.matrix-dialog__footer {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--rf-space-2) var(--rf-space-4);
}

.matrix-dialog__detection {
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--rf-space-2);
  min-width: 0;
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.matrix-dialog__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2) var(--rf-space-4);
  margin-bottom: var(--rf-space-2);
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.matrix-dialog__resolving {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
}

.matrix-dialog__spin {
  animation: matrix-dialog-spin 1s linear infinite;
}

@keyframes matrix-dialog-spin {
  to {
    transform: rotate(360deg);
  }
}

.matrix-dialog__failure {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
  margin-bottom: var(--rf-space-2);
  color: var(--p-status-error-color);
}

.matrix-dialog__failure p {
  flex: 1 1 20rem;
  margin: 0;
}

.matrix-dialog__matrix {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

.matrix-dialog__matrix--outdated {
  opacity: 0.5;
}

.matrix-dialog__filter {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-2);
  margin-left: auto;
  color: var(--rf-color-text);
}

.matrix-dialog__issues {
  display: grid;
  gap: var(--rf-space-1);
  margin-bottom: var(--rf-space-2);
}

.matrix-dialog__issues p {
  display: flex;
  align-items: center;
  gap: var(--rf-space-2);
  margin: 0;
}

.matrix-dialog__issues [data-severity='error'] svg {
  color: var(--p-status-error-color);
}

.matrix-dialog__issues [data-severity='warning'] svg {
  color: var(--p-status-warn-color);
}
</style>

<style>
/* Every row it can show counts: the height it asks for, not PrimeVue's 90 %. */
.p-dialog.matrix-dialog {
  max-height: calc(100dvh - 2rem);
}

.matrix-dialog__content {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-height: 0;
}

/* The phone's dialog has the whole screen already. */
:root[data-layout='phone'] .matrix-dialog .p-dialog-maximize-button {
  display: none;
}

/* On a short screen the content scrolls, rather than the table being left without rows. */
:root[data-layout='phone'] .matrix-dialog__content {
  overflow-y: auto;
}

:root[data-layout='phone'] .matrix-dialog__matrix {
  flex: 1 0 auto;
}

:root[data-layout='phone'] .matrix-dialog__queue {
  flex: 1 1 auto;
}
</style>
