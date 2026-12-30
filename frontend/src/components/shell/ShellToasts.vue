<script setup lang="ts">
import { Check, CircleX, Info, Play, TriangleAlert, Undo2 } from '@lucide/vue'
import { useEventListener } from '@vueuse/core'
import Button from 'primevue/button'
import Toast, { type ToastMessageOptions } from 'primevue/toast'
import { useToast } from 'primevue/usetoast'
import { type Component, computed, nextTick, onMounted, ref, toRaw, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import { ApiError } from '@/api/client'
import { useQueueStart } from '@/composables/useQueueStart'
import { useQueueStore } from '@/stores/queue'
import {
  type Toast as StoreToast,
  type ToastAction,
  type ToastSeverity,
  useToastStore,
} from '@/stores/toasts'

import { NAV_BAR_HEIGHT } from './NavBar.vue'
import { STATUS_BAR_HEIGHT } from './StatusBar.vue'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const toasts = useToastStore()
const toast = useToast()
const { canStart, start } = useQueueStart()
const queue = useQueueStore()

const ICONS: Record<ToastSeverity, Component> = {
  success: Check,
  info: Info,
  warn: TriangleAlert,
  error: CircleX,
  secondary: Info,
}

/** The store's id of each message on screen. */
const ids = new WeakMap<object, number>()
const onScreen = new Set<number>()

function show(items: typeof toasts.items): void {
  for (const item of items) {
    if (onScreen.has(item.id)) continue
    onScreen.add(item.id)
    const message: ToastMessageOptions = {
      severity: item.severity,
      summary: item.summary,
      detail: item.detail,
      life: item.life,
    }
    ids.set(message, item.id)
    toast.add(message)
  }
}

// PrimeVue's toast drops messages added before it listens, so the first ones wait for its mount.
// A toast leaves the store only when it leaves the screen: the API client shows one "cannot be
// reached" toast at a time by looking for it in the store.
onMounted(() => watch(() => toasts.items, show, { immediate: true, deep: true }))

/**
 * Bottom right, clear of the header's controls and of the status bar's actions. The focus must
 * never be hidden under them (WCAG 2.4.11): on something they cover they go to the top right,
 * and where they cover it there too, out of sight until the focus moves on.
 */
const atTop = ref(false)
const aside = ref(false)
const position = computed(() => ({
  root: {
    class: { 'shell-toasts--aside': aside.value },
    style: atTop.value
      ? { top: 'calc(var(--rf-safe-top) + var(--rf-space-3))', bottom: 'auto' }
      : {
          top: 'auto',
          bottom: `calc(var(${STATUS_BAR_HEIGHT}, 0px) + var(${NAV_BAR_HEIGHT}, 0px) + var(--rf-space-3))`,
        },
  },
}))

function covered(focused: Element): boolean {
  const box = focused.getBoundingClientRect()
  return [...document.querySelectorAll('.shell-toasts .p-toast-message')].some((message) => {
    const over = message.getBoundingClientRect()
    const across = over.left < box.right && box.left < over.right
    return across && over.top < box.bottom && box.top < over.bottom
  })
}

useEventListener(document, 'focusin', async (event: FocusEvent) => {
  const focused = event.target
  if (!(focused instanceof Element) || focused.closest('.shell-toasts') !== null) return
  aside.value = false
  if (!covered(focused)) return
  atTop.value = !atTop.value
  await nextTick()
  if (document.activeElement === focused && covered(focused)) aside.value = true
})

function closed(event: { message: ToastMessageOptions }): void {
  const id = ids.get(toRaw(event.message))
  if (id === undefined) return
  onScreen.delete(id)
  toasts.dismiss(id)
}

/** The store's toast of a message on screen. */
function itemOf(message: ToastMessageOptions): StoreToast | undefined {
  const id = ids.get(toRaw(message))
  return toasts.items.find((item) => item.id === id)
}

/** The toast's jobs that still wait: a job that has started or gone is not undone. */
function waitingOf(message: ToastMessageOptions): string[] {
  const added = new Set(itemOf(message)?.jobs ?? [])
  return queue.jobs
    .filter((job) => added.has(job.id) && job.state === 'waiting')
    .map((job) => job.id)
}

/** The toast's actions that would do something now: Open queue is no use on the Queue view. */
function actionsOf(message: ToastMessageOptions): ToastAction[] {
  return (itemOf(message)?.actions ?? []).filter((action) => {
    if (action === 'start') return canStart.value
    if (action === 'undo') return waitingOf(message).length > 0
    return route.name !== 'queue'
  })
}

function iconOf(message: ToastMessageOptions): Component {
  return ICONS[(message.severity ?? 'info') as ToastSeverity]
}

async function startNow(message: ToastMessageOptions): Promise<void> {
  toast.remove(message)
  await start()
}

async function undo(message: ToastMessageOptions): Promise<void> {
  const waiting = waitingOf(message)
  toast.remove(message)
  try {
    await Promise.all(waiting.map((id) => queue.remove(id)))
  } catch (error) {
    // The API client has shown the problem as a toast.
    if (!(error instanceof ApiError)) throw error
  }
}

async function openQueue(message: ToastMessageOptions): Promise<void> {
  toast.remove(message)
  await router.push({ name: 'queue' })
}
</script>

<template>
  <Toast
    class="shell-toasts"
    :position="atTop ? 'top-right' : 'bottom-right'"
    :pt="position"
    @close="closed"
    @life-end="closed"
  >
    <template #message="{ message }">
      <component
        :is="iconOf(message)"
        class="p-toast-message-icon"
        :size="18"
        :stroke-width="2.25"
        aria-hidden="true"
      />
      <div class="p-toast-message-text">
        <span class="p-toast-summary">{{ message.summary }}</span>
        <div v-if="message.detail" class="p-toast-detail">{{ message.detail }}</div>
        <div v-if="itemOf(message)?.path" class="shell-toasts__path" dir="ltr">
          {{ itemOf(message)?.path }}
        </div>
      </div>
      <div v-if="actionsOf(message).length > 0" class="shell-toasts__actions">
        <Button
          v-if="actionsOf(message).includes('start')"
          size="small"
          severity="secondary"
          outlined
          data-action="start"
          :label="t('shell.queued.startNow')"
          @click="startNow(message)"
        >
          <template #icon>
            <Play :size="14" aria-hidden="true" />
          </template>
        </Button>
        <Button
          v-if="actionsOf(message).includes('openQueue')"
          size="small"
          severity="secondary"
          outlined
          data-action="openQueue"
          :label="t('shell.queued.openQueue')"
          @click="openQueue(message)"
        />
        <Button
          v-if="actionsOf(message).includes('undo')"
          size="small"
          severity="secondary"
          text
          data-action="undo"
          :label="t('shell.queued.undo')"
          @click="undo(message)"
        >
          <template #icon>
            <Undo2 :size="14" aria-hidden="true" />
          </template>
        </Button>
      </div>
    </template>
  </Toast>
</template>

<!-- Not scoped: the toast is teleported to <body>, out of reach of the scope attribute. -->
<style>
.shell-toasts .p-toast-detail {
  white-space: pre-line;
  overflow-wrap: anywhere;
}

:root[data-layout='phone'] .shell-toasts {
  right: calc(var(--rf-safe-right) + var(--rf-space-3)) !important;
  width: min(25rem, 100vw - var(--rf-safe-left) - var(--rf-safe-right) - 2 * var(--rf-space-3));
  /* A stack that is higher than the room above its place scrolls instead of leaving the screen. */
  max-height: calc(
    100dvh - var(--rf-safe-top) - var(--shell-status-bar-height, 0px) -
      var(--shell-nav-bar-height, 0px) - 2 * var(--rf-space-3)
  );
  overflow-y: auto;
}

.shell-toasts--aside {
  visibility: hidden;
}

/* A note on the panel's own ground: ink text, the state told by its icon and its border colour.
   The theme's toast colours are see-through and blurred over the page. */
.shell-toasts .p-toast-message {
  --shell-toast-tone: var(--p-status-info-color);
  --shell-toast-edge: var(--p-status-info-border-color);

  border: 1px solid var(--shell-toast-edge);
  border-radius: var(--rf-radius-md);
  background: var(--rf-color-surface);
  color: var(--rf-color-text);
  box-shadow: 0 6px 20px -8px rgb(18 22 30 / 0.28);
  backdrop-filter: none;
}

.shell-toasts .p-toast-message-success {
  --shell-toast-tone: var(--p-status-ok-color);
  --shell-toast-edge: var(--p-status-ok-border-color);
}

.shell-toasts .p-toast-message-warn {
  --shell-toast-tone: var(--p-status-warn-color);
  --shell-toast-edge: var(--p-status-warn-border-color);
}

.shell-toasts .p-toast-message-error {
  --shell-toast-tone: var(--p-status-error-color);
  --shell-toast-edge: var(--p-status-error-border-color);
}

.shell-toasts .p-toast-message .p-toast-message-icon {
  color: var(--shell-toast-tone);
}

.shell-toasts .p-toast-message .p-toast-summary {
  color: var(--rf-color-text);
  font-weight: var(--rf-font-weight-bold);
}

.shell-toasts .p-toast-message .p-toast-detail {
  color: var(--rf-color-text);
}

.shell-toasts__path {
  font-family: var(--rf-font-mono);
  font-size: var(--rf-font-size-xs);
  color: var(--rf-color-text-muted);
  overflow-wrap: anywhere;
}

/* The icon, the text and the close button, and under them the actions. */
.shell-toasts .p-toast-message-content {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
}

.shell-toasts__actions {
  display: flex;
  grid-row: 2;
  grid-column: 2 / -1;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

/* The whole width of the message, so that three actions fit one row. */
:root[data-layout='phone'] .shell-toasts__actions {
  grid-column: 1 / -1;
}

:root[data-layout='phone'] .shell-toasts__actions > .p-button {
  flex: 1 1 auto;
  padding-inline: var(--rf-space-2);
}

@media (width < 22rem) {
  .shell-toasts__actions svg {
    display: none;
  }
}

.shell-toasts .p-toast-message .p-toast-close-button {
  color: var(--rf-color-text-muted);
}

.shell-toasts .p-toast-message .p-toast-close-button:hover {
  background: var(--rf-color-surface-hover);
  color: var(--rf-color-text);
}

/* PrimeVue pulls the button past the toast's edge, which clips that part of its target. */
@media (pointer: coarse) {
  .shell-toasts .p-toast-message .p-toast-close-button {
    margin: 0;
  }
}
</style>
