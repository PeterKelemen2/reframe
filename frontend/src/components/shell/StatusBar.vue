<script lang="ts">
/** The CSS variable with the status bar's height while it is shown (toasts keep clear of it). */
export const STATUS_BAR_HEIGHT = '--shell-status-bar-height'
</script>

<script setup lang="ts">
import { Check, ChevronDown, ListVideo, LoaderCircle, Play, Plus, TriangleAlert } from '@lucide/vue'
import { useResizeObserver } from '@vueuse/core'
import Button from 'primevue/button'
import Menu from 'primevue/menu'
import type { MenuItem } from 'primevue/menuitem'
import Popover from 'primevue/popover'
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  useId,
  useTemplateRef,
  watch,
} from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRouter } from 'vue-router'

import { vTooltip } from '@/components/base/tooltip'
import ApplyToGroupDialog from '@/components/batch/ApplyToGroupDialog.vue'
import { useInView } from '@/composables/useInView'
import { type ChangesQuestion, useQueueActions } from '@/composables/useQueueActions'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { useEditorStore } from '@/stores/editor'
import { useQueueStore } from '@/stores/queue'
import { useSourcesStore } from '@/stores/sources'

import ConnectionStatus from './ConnectionStatus.vue'
import { focusLost } from './focus'
import FocusSafeButton from './FocusSafeButton'
import { identityParts, jobIdentity } from './identity'
import ValidationSummary from './ValidationSummary.vue'

const { t } = useI18n()
const editor = useEditorStore()
const queue = useQueueStore()
const sources = useSourcesStore()
const actions = useQueueActions()
const id = useId()
const phone = usePhoneLayout()
const router = useRouter()
const {
  canAdd,
  canAddOnly,
  canAddAll,
  canStart,
  busy,
  activeGroup,
  changes,
  updating,
  addLabel,
  queued,
  queuedLabel,
} = actions

/** The button whose add is under way shows the wait; a shortcut's add is the primary one's. */
const adding = ref<'only' | 'all' | null>(null)

async function run(which: 'only' | 'all', action: () => Promise<void>): Promise<void> {
  adding.value = which
  try {
    await action()
  } finally {
    adding.value = null
  }
}

/**
 * Everything the primary add queues is in the queue already: the button says so and opens the
 * queue, and stays enabled so that it keeps the focus and can be read.
 */
const isQueued = computed(() => queued.value !== null && !busy.value)

/** The add's other label: the button keeps the width of the longer one, so it does not jump. */
const otherLabel = computed(() => {
  if (isQueued.value) return addLabel.value
  const count = updating.value ? 1 : (activeGroup.value?.count ?? 1)
  return t('shell.queue.queuedState', { n: count }, count)
})

function primary(): void {
  if (isQueued.value) void router.push({ name: 'queue' })
  else void actions.addCurrent()
}

/** Sources open besides the ones the primary add queues. */
const othersOpen = computed(() => sources.entries.length > (activeGroup.value?.count ?? 1))

/**
 * The primary add with its shortcut, then its other ways: the shown file alone (in a group),
 * every open file.
 */
const moreItems = computed<MenuItem[]>(() => {
  const items: MenuItem[] = []
  if (activeGroup.value === null && !othersOpen.value && !updating.value) return items
  if (!isQueued.value) {
    items.push({
      label: addLabel.value,
      action: 'add',
      shortcut: t('shell.keys.addToQueue'),
      disabled: !canAdd.value,
      command: () => void actions.addCurrent(),
    })
  }
  if (updating.value) {
    items.push({
      label: t('shell.queue.addNew'),
      action: 'add-new',
      disabled: !canAddOnly.value,
      command: () => void run('only', actions.addOnly),
    })
  } else if (activeGroup.value !== null) {
    const label = activeGroup.value.label
    items.push({
      label:
        label === null ? t('shell.queue.onlyThisLabel') : t('shell.queue.onlyLabel', { label }),
      action: 'only',
      disabled: !canAddOnly.value,
      command: () => void run('only', actions.addOnly),
    })
  }
  if (othersOpen.value) {
    items.push({
      label: t('shell.queue.addAll'),
      action: 'add-all',
      disabled: !canAddAll.value,
      command: () => void run('all', actions.addAll),
    })
  }
  return items
})
const moreAvailable = computed(() => moreItems.value.some((item) => !item.disabled))
const moreMenu = useTemplateRef<InstanceType<typeof Menu>>('moreMenu')
const moreOpen = ref(false)
const MORE_PT = {
  root: { id: `${id}-more` },
  item: ({ context: { item } }: { context: { item: MenuItem } }) => ({
    'data-action': item.action as string,
    // The menu names an item by its label only: the shortcut it shows goes into the name too.
    ...(item.shortcut
      ? {
          'aria-keyshortcuts': 'Control+Enter',
          'aria-label': t('shell.queue.withShortcut', {
            action: String(item.label),
            key: String(item.shortcut),
          }),
        }
      : {}),
  }),
}

/** A pointer's pick leaves the focus on the closed menu: it goes back to the menu's button. */
function moreHidden(): void {
  moreOpen.value = false
  void nextTick(() => {
    if (focusLost()) root.value?.querySelector<HTMLElement>('.status-bar__more')?.focus()
  })
}

const shortcut = computed(() => ({
  value: t('shell.queue.shortcut', { key: t('shell.keys.addToQueue') }),
  // A tooltip left over the question would cover its buttons.
  disabled: changes.value !== null || isQueued.value,
}))

const root = useTemplateRef<HTMLElement>('root')
/** The question on screen; it stays while the popover fades out. */
const onScreen = shallowRef<ChangesQuestion | null>(null)
const guard = useTemplateRef<InstanceType<typeof Popover>>('guard')

// The question belongs to the file it was asked about.
watch(
  () => editor.session,
  () => actions.dismissChanges(),
)

function addButton(): HTMLElement | null {
  return root.value?.querySelector<HTMLElement>('.status-bar__add') ?? null
}

/** The focus that was in the question, or that went away with it, goes back to the add. */
function focusAdd(): void {
  void nextTick(() => {
    const inGuard = document.getElementById(`${id}-guard`)?.contains(document.activeElement)
    if (inGuard || focusLost()) addButton()?.focus()
  })
}

watch(changes, (question) => {
  if (question !== null) onScreen.value = question
})

watch(
  () => changes.value !== null,
  async (open) => {
    if (!open) {
      guard.value?.hide()
      return
    }
    await nextTick()
    const anchor = addButton()
    // The anchor counts as the popover's own trigger: a click on it does not close the question.
    if (anchor !== null) guard.value?.show({ currentTarget: anchor } as unknown as Event, anchor)
  },
)

function guardShown(): void {
  document
    .getElementById(`${id}-guard`)
    ?.querySelector<HTMLElement>('[data-action="changes-apply"]')
    ?.focus()
}

/** A click outside the question, or Escape, cancels it. */
function guardHidden(): void {
  if (changes.value !== null) cancelChanges()
}

const apply = ref<{ groupId: string; name: string } | null>(null)
const applyOpen = ref(false)

function applyFirst(): void {
  const asked = changes.value
  actions.dismissChanges()
  if (asked === null) return
  const name = sources.grouping?.groups?.find((group) => group.id === asked.groupId)?.name ?? ''
  apply.value = { groupId: asked.groupId, name }
  applyOpen.value = true
}

function cancelChanges(): void {
  actions.dismissChanges()
  focusAdd()
}

function queueWithoutChanges(): void {
  void actions.addGroup()
  focusAdd()
}

const outputPath = computed(() => editor.job?.output?.path || null)

/** `The Sopranos · S03E02 · MKV`: the parsed name of the shown file, once its draft is in. */
const identity = computed(() => {
  const job = editor.job
  if (job === null) return null
  const path = job.source.path
  const draft = editor.draft?.job.source.path === path ? editor.draft : null
  return jobIdentity(identityParts(draft?.naming?.fields, path, job.output?.container))
})

const barHeight = ref(0)
useResizeObserver(root, ([entry]) => {
  barHeight.value = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect.height ?? 0
})
const inView = useInView()
function forgetHeight(): void {
  document.documentElement.style.removeProperty(STATUS_BAR_HEIGHT)
}
watch(
  () => (inView.value ? Math.ceil(barHeight.value) : 0),
  (height) => {
    if (height === 0) forgetHeight()
    else document.documentElement.style.setProperty(STATUS_BAR_HEIGHT, `${height}px`)
  },
  { flush: 'sync' },
)
onBeforeUnmount(forgetHeight)

const queueSummary = computed(() => {
  const { running, paused, waiting } = queue.counts
  const parts: string[] = []
  if (running > 0) parts.push(t('shell.queue.running', { n: running }))
  if (paused > 0) parts.push(t('shell.queue.paused', { n: paused }))
  if (waiting > 0) parts.push(t('shell.queue.waiting', { n: waiting }))
  return parts.length === 0
    ? t('shell.queue.idle')
    : t('shell.queue.summary', { parts: parts.join(' · ') })
})
</script>

<template>
  <section ref="root" class="status-bar" :aria-label="t('shell.status.label')">
    <Popover
      ref="guard"
      class="status-bar__guard"
      :pt="{
        root: {
          role: 'alertdialog',
          'aria-labelledby': `${id}-changes`,
          'data-state': 'changes',
        },
      }"
      @show="guardShown"
      @hide="guardHidden"
    >
      <div
        v-if="onScreen"
        :id="`${id}-guard`"
        class="status-bar__changes"
        @keydown.esc.stop.prevent="cancelChanges"
      >
        <p :id="`${id}-changes`" class="status-bar__changes-text">
          <TriangleAlert class="status-bar__changes-icon" :size="16" aria-hidden="true" />
          {{ t('shell.queue.changes.text', { label: onScreen.label }) }}
        </p>
        <div class="status-bar__changes-actions">
          <Button
            size="small"
            :label="t('shell.queue.changes.apply')"
            data-action="changes-apply"
            @click="applyFirst"
          />
          <Button
            size="small"
            severity="secondary"
            outlined
            :label="t('shell.queue.changes.queue')"
            data-action="changes-queue"
            @click="queueWithoutChanges"
          />
          <Button
            size="small"
            severity="secondary"
            text
            :label="t('shell.queue.changes.cancel')"
            data-action="changes-cancel"
            @click="cancelChanges"
          />
        </div>
      </div>
    </Popover>
    <span v-if="identity" class="status-bar__identity" data-field="identity">{{ identity }}</span>
    <div class="status-bar__output" data-field="output">
      <span class="status-bar__caption">{{ t('shell.status.output') }}</span>
      <span
        v-if="outputPath"
        v-tooltip.top="outputPath"
        class="status-bar__path"
        data-field="output-path"
      >
        <span dir="ltr">{{ outputPath }}</span>
      </span>
      <span v-else class="status-bar__path status-bar__path--none">
        {{ t('shell.status.noOutput') }}
      </span>
    </div>
    <ValidationSummary v-if="editor.job !== null" />
    <!-- On a phone the bar below has it. -->
    <ConnectionStatus v-if="!phone" />
    <RouterLink to="/queue" class="status-bar__queue" data-field="queue">
      <ListVideo :size="16" aria-hidden="true" />
      {{ queueSummary }}
    </RouterLink>
    <div class="status-bar__actions">
      <div
        class="status-bar__split"
        :class="{
          'status-bar__split--more': moreItems.length > 0,
          'status-bar__split--queued': isQueued,
        }"
      >
        <FocusSafeButton
          v-tooltip.top="shortcut"
          class="status-bar__add"
          size="small"
          :label="isQueued ? queuedLabel : addLabel"
          :severity="isQueued ? 'secondary' : undefined"
          :outlined="isQueued"
          :disabled="!isQueued && !canAdd"
          :aria-busy="(busy && adding === null) || undefined"
          :aria-keyshortcuts="isQueued ? undefined : 'Control+Enter'"
          :data-state="isQueued ? 'queued' : undefined"
          @click="primary"
        >
          <span class="status-bar__add-faces">
            <span class="status-bar__add-face">
              <LoaderCircle
                v-if="busy && adding === null"
                class="status-bar__spin"
                :size="16"
                aria-hidden="true"
              />
              <Check v-else-if="isQueued" :size="16" aria-hidden="true" />
              <Plus v-else :size="16" aria-hidden="true" />
              <span class="p-button-label">{{ isQueued ? queuedLabel : addLabel }}</span>
            </span>
            <span
              class="status-bar__add-face status-bar__add-face--other"
              :data-other="otherLabel"
              aria-hidden="true"
            />
          </span>
        </FocusSafeButton>
        <FocusSafeButton
          v-if="moreItems.length > 0"
          class="status-bar__more"
          size="small"
          :severity="isQueued ? 'secondary' : undefined"
          :outlined="isQueued"
          :aria-label="t('shell.queue.more')"
          aria-haspopup="menu"
          :aria-expanded="moreOpen"
          :aria-controls="moreOpen ? `${id}-more` : undefined"
          :disabled="!moreAvailable"
          :aria-busy="(busy && adding !== null) || undefined"
          @click="moreMenu?.toggle($event)"
        >
          <template #icon>
            <LoaderCircle
              v-if="busy && adding !== null"
              class="status-bar__spin"
              :size="16"
              aria-hidden="true"
            />
            <ChevronDown v-else :size="16" aria-hidden="true" />
          </template>
        </FocusSafeButton>
      </div>
      <Menu
        ref="moreMenu"
        class="status-bar__menu"
        :model="moreItems"
        :pt="MORE_PT"
        popup
        @show="moreOpen = true"
        @hide="moreHidden"
      >
        <template #item="{ item, props: itemProps }">
          <a v-bind="itemProps.action" class="status-bar__menu-item">
            <span>{{ item.label }}</span
            ><template v-if="item.shortcut"
              >{{ ' ' }}<kbd class="status-bar__menu-key">{{ item.shortcut }}</kbd></template
            >
          </a>
        </template>
      </Menu>
      <FocusSafeButton
        class="status-bar__start"
        size="small"
        severity="secondary"
        outlined
        :label="t('shell.queue.start')"
        :disabled="!canStart"
        @click="actions.start()"
      >
        <template #icon>
          <Play :size="16" aria-hidden="true" />
        </template>
      </FocusSafeButton>
    </div>
    <ApplyToGroupDialog
      v-if="apply"
      v-model:visible="applyOpen"
      :group-id="apply.groupId"
      :group-name="apply.name"
      @closed="focusAdd"
    />
  </section>
</template>

<style scoped>
.status-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2) var(--rf-space-4);
  min-height: 3.5rem;
  padding: var(--rf-space-2) var(--rf-space-4);
  border-top: 1px solid var(--rf-color-border);
  background: var(--rf-color-surface);
  font-size: var(--rf-font-size-sm);
}

.status-bar__identity {
  overflow: hidden;
  flex: 0 1 auto;
  min-width: 0;
  max-width: 22rem;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Below 1200 px the bar keeps one row: the identity gives way, as the title above says it. */
@media (width < 75rem) {
  .status-bar__identity {
    display: none;
  }
}

.status-bar__output {
  display: flex;
  flex: 1 1 8rem;
  align-items: baseline;
  gap: var(--rf-space-2);
  min-width: 0;
}

.status-bar__caption {
  flex: none;
  color: var(--rf-color-text-muted);
}

.status-bar__path {
  overflow: hidden;
  font-family: var(--rf-font-mono);
  font-size: var(--rf-font-size-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
  /* The file name at the end matters most: the ellipsis cuts the start of the path. */
  direction: rtl;
  text-align: left;
}

.status-bar__path--none {
  font-family: inherit;
  font-size: inherit;
  color: var(--rf-color-text-muted);
  direction: ltr;
}

.status-bar__queue {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
  border-radius: var(--rf-radius-sm);
  color: var(--rf-color-text-muted);
  text-decoration: none;
}

.status-bar__queue:hover,
.status-bar__queue:focus-visible {
  color: var(--rf-color-text);
  text-decoration: underline;
}

.status-bar__spin {
  animation: status-bar-spin 1s linear infinite;
}

@keyframes status-bar-spin {
  to {
    transform: rotate(360deg);
  }
}

.status-bar__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
  margin-left: auto;
}

.status-bar__changes {
  display: grid;
  gap: var(--rf-space-3);
  max-width: 26rem;
}

.status-bar__changes-text {
  display: flex;
  gap: var(--rf-space-2);
  margin: 0;
  text-wrap: pretty;
}

.status-bar__changes-icon {
  flex: none;
  margin-top: 0.125rem;
  color: var(--p-status-warn-color);
}

.status-bar__changes-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

:root[data-layout='phone'] .status-bar__changes {
  max-width: none;
}

:root[data-layout='phone'] .status-bar__changes-actions > .p-button {
  flex: 1 1 auto;
}

/* The primary add and the menu of its other ways read as one button. */
.status-bar__split {
  display: inline-flex;
}

/* An unseen, unread copy of the other face (icon and label) sizes the button; the shown face is
   centred in it. */
.status-bar__add-faces {
  display: inline-grid;
  justify-items: center;
  font-weight: var(--p-button-label-font-weight);
}

.status-bar__add-face {
  display: inline-flex;
  grid-area: 1 / 1;
  align-items: center;
  gap: var(--p-button-gap);
}

.status-bar__add-face--other {
  visibility: hidden;
}

.status-bar__add-face--other::before {
  content: '';
  width: 1rem;
}

.status-bar__add-face--other::after {
  content: attr(data-other) / '';
}

.status-bar__split--more .status-bar__add {
  border-start-end-radius: 0;
  border-end-end-radius: 0;
}

.status-bar__more {
  border-inline-start: 1px solid var(--rf-color-surface);
  border-start-start-radius: 0;
  border-end-start-radius: 0;
}

.status-bar__more.p-button-icon-only {
  width: auto;
  padding-inline: var(--rf-space-2);
}

/* Two outlined halves share the add's border as their divider. */
.status-bar__split--queued .status-bar__more {
  border-inline-start-width: 0;
}

.status-bar__menu-item {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--rf-space-4);
}

.status-bar__menu-key {
  padding: 0 0.3em;
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-sm);
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
}

/* One row on a phone: the issues and the queue's actions. The Output card shows the whole path,
   and the bar below leads to the queue. */
:root[data-layout='phone'] .status-bar {
  flex-wrap: nowrap;
  gap: var(--rf-space-2);
  min-height: 0;
  padding: var(--rf-space-1) var(--rf-space-2);
}

:root[data-layout='phone'] .status-bar__output,
:root[data-layout='phone'] .status-bar__queue {
  display: none;
}

:root[data-layout='phone'] .status-bar__actions {
  flex: 1 1 0;
  flex-wrap: nowrap;
  min-width: 0;
}

:root[data-layout='phone'] .status-bar__split {
  flex: 1 1 0;
  min-width: 0;
}

:root[data-layout='phone'] .status-bar__actions .p-button {
  min-width: var(--rf-touch-target);
  min-height: max(2.25rem, var(--rf-touch-target));
}

/* The button takes the width that is left, and a long label a second line. */
:root[data-layout='phone'] .status-bar__add {
  flex: 1 1 0;
  min-width: 0;
  padding: 0 var(--rf-space-1);
  line-height: var(--rf-line-height-tight);
}

:root[data-layout='phone'] .status-bar__add-face {
  text-align: start;
  text-wrap: balance;
}

:root[data-layout='phone'] .status-bar__add-face--other {
  display: none;
}

:root[data-layout='phone'] .status-bar__add-faces,
:root[data-layout='phone'] .status-bar__add-face {
  gap: var(--rf-space-1);
}

:root[data-layout='phone'] .status-bar__start {
  flex: none;
}

:root[data-layout='phone'] .status-bar__start svg {
  display: none;
}

@container workspace (width >= 40rem) {
  :root[data-layout='phone'] .status-bar__queue {
    display: inline-flex;
  }

  :root[data-layout='phone'] .status-bar__actions {
    flex: none;
  }

  :root[data-layout='phone'] .status-bar__add {
    padding-inline: var(--rf-space-3);
  }
}

@media (pointer: coarse) {
  .status-bar__queue {
    min-height: var(--rf-touch-target);
  }
}
</style>
