<script setup lang="ts">
import { ArrowDown, ArrowUp, Ellipsis, LoaderCircle } from '@lucide/vue'
import { useEventListener } from '@vueuse/core'
import Menu from 'primevue/menu'
import type { MenuItem } from 'primevue/menuitem'
import {
  type Component,
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  useId,
  useTemplateRef,
  watch,
} from 'vue'
import { useI18n } from 'vue-i18n'

import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { usePhoneLayout } from '@/composables/usePhoneLayout'

import { type JobAction, sourceName } from './format'
import type { JobRow } from './useJobActions'
import { ACTION_ICON, MENU_ACTIONS, useJobText } from './useJobText'

/** A card's *⋯* button with the job's other actions. */
const props = defineProps<{
  row: JobRow
  /** The job being loaded into the editor. */
  editing: string | null
}>()
const emit = defineEmits<{
  act: [action: JobAction, button: HTMLElement]
  move: [way: 'up' | 'down']
  /** The menu took the focus from the button, or gives it back. */
  open: []
  close: []
}>()

type Entry = JobAction | 'up' | 'down'

const { t } = useI18n()
const { actionTip } = useJobText()
const id = useId()
const root = useTemplateRef<HTMLElement>('root')

const available = computed<Entry[]>(() => [
  ...(props.row.movable ? (['up', 'down'] as const) : []),
  ...props.row.actions.filter((action) => MENU_ACTIONS.has(action)),
])

const isOpen = ref(false)
/** The entries of the open menu: they keep their places when the job's state changes. */
const shown = ref<Entry[]>([])

function item(entry: Entry): MenuItem {
  const missing = !available.value.includes(entry)
  if (entry === 'up' || entry === 'down') {
    return {
      label: entry === 'up' ? t('queue.actionTips.moveUp') : t('queue.actionTips.moveDown'),
      entry,
      glyph: entry === 'up' ? ArrowUp : ArrowDown,
      disabled: missing || props.row[entry] === null,
      command: () => emit('move', entry),
    }
  }
  return {
    label: actionTip(entry),
    entry,
    glyph: ACTION_ICON[entry],
    disabled: missing || (entry === 'edit' && props.editing !== null),
    command: () => emit('act', entry, root.value!),
  }
}
const items = computed(() => shown.value.map(item))
const busy = computed(() => props.editing === props.row.job.id)

const MENU_PT = {
  root: { id: `${id}-menu` },
  item: ({ context }: { context: { item: MenuItem } }) => {
    const entry = context.item.entry as Entry
    return entry === 'up' || entry === 'down' ? { 'data-move': entry } : { 'data-action': entry }
  },
}

const menu = useTemplateRef<InstanceType<typeof Menu>>('menu')

function toggle(event: Event): void {
  if (!isOpen.value) shown.value = available.value
  menu.value?.toggle(event)
}

// There the menu is a sheet, at no place of its button's.
const phone = usePhoneLayout()

function opened(): void {
  isOpen.value = true
  // A turn of the phone scrolls the cards behind the sheet, and PrimeVue closes a menu on that.
  if (phone.value) {
    ;(menu.value as unknown as { unbindScrollListener(): void }).unbindScrollListener()
  }
  emit('open')
}

function closed(): void {
  isOpen.value = false
  emit('close')
}

onBeforeUnmount(() => {
  if (isOpen.value) closed()
})

function align(): void {
  ;(menu.value as unknown as { alignOverlay(): void } | null)?.alignOverlay()
}

// PrimeVue places the menu once. Another job that ends or leaves moves this card.
let top = 0
watch(
  [isOpen, () => props.row],
  async () => {
    if (!isOpen.value) return
    const moved = top
    await nextTick()
    top = root.value?.getBoundingClientRect().top ?? 0
    if (isOpen.value && moved !== top) align()
  },
  { flush: 'post' },
)
// On a touch screen PrimeVue leaves an open menu where the button was.
useEventListener(window, 'resize', () => {
  if (!phone.value) menu.value?.hide()
})
watch(phone, () => menu.value?.hide())
</script>

<template>
  <div ref="root" class="job-menu">
    <FocusSafeButton
      class="job-menu__button"
      text
      size="small"
      severity="secondary"
      data-action="more"
      aria-haspopup="menu"
      :aria-expanded="isOpen"
      :aria-controls="isOpen ? `${id}-menu` : undefined"
      :aria-busy="busy || undefined"
      :aria-label="t('queue.actions.more', { job: sourceName(row.job) })"
      @click="toggle"
    >
      <template #icon>
        <LoaderCircle v-if="busy" class="job-menu__spin" :size="20" aria-hidden="true" />
        <Ellipsis v-else :size="20" aria-hidden="true" />
      </template>
    </FocusSafeButton>
    <Menu
      ref="menu"
      class="job-menu__list"
      :model="items"
      :aria-label="t('queue.actions.more', { job: sourceName(row.job) })"
      :pt="MENU_PT"
      popup
      @show="opened"
      @hide="closed"
    >
      <template #item="{ item: entry, props: itemProps }">
        <a v-bind="itemProps.action" class="job-menu__item">
          <component :is="entry.glyph as Component" :size="18" aria-hidden="true" />
          {{ entry.label }}
        </a>
      </template>
    </Menu>
  </div>
</template>

<style scoped>
.job-menu__button {
  width: max(2.25rem, var(--rf-touch-target));
  height: max(2.25rem, var(--rf-touch-target));
}

.job-menu__item {
  box-sizing: border-box;
  min-height: var(--rf-touch-target);
}

.job-menu__spin {
  animation: job-menu-spin 1s linear infinite;
}

@keyframes job-menu-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
