<script setup lang="ts">
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import { useResizeObserver } from '@vueuse/core'
import {
  type Component,
  computed,
  defineAsyncComponent,
  nextTick,
  ref,
  useTemplateRef,
  watch,
} from 'vue'
import { useI18n } from 'vue-i18n'

import { EDITOR_TABS, type EditorTabId } from '@/components/editor/tabs/registry'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { useUiStore } from '@/stores/ui'

import { useKeptScroll } from './keptScroll'

const { t } = useI18n()
const ui = useUiStore()
const phone = usePhoneLayout()

/** Each tab's code loads the first time the tab is shown. */
const components = Object.fromEntries(
  EDITOR_TABS.map((tab) => [tab.id, defineAsyncComponent(tab.component)]),
) as Record<EditorTabId, Component>

const active = computed({
  get: () => ui.activeTab,
  set: (value: string | number) => {
    const tab = EDITOR_TABS.find((candidate) => candidate.id === value)
    if (tab) ui.activeTab = tab.id
  },
})

const panels = useTemplateRef<{ $el: HTMLElement }>('panels')
const tabs = useTemplateRef<{ $el: HTMLElement }>('tabs')

/** `--workspace-preview-gain` of `element`, in pixels: 0 where it is not set. */
function previewGain(element: HTMLElement): number {
  const value = getComputedStyle(element).getPropertyValue('--workspace-preview-gain').trim()
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  return value.endsWith('rem') ? (Number.parseFloat(value) || 0) * rem : 0
}

/**
 * The eight tabs wrap to a second row when one row cannot hold them (beside the open preview at
 * about 1024 px): a tab behind the scroll arrow is a tab nobody finds. The choice is made for the
 * width beside the open preview, also on a tab that folds it, so the panels do not move up and
 * down between tabs. The tabs' widths do not change when they wrap, so it cannot flip back and
 * forth. A phone has no height for a second row: the one row scrolls, with the open tab in sight.
 */
const wrapped = ref(false)

/** Room beside the open tab for PrimeVue's scroll arrow and the edge of the next tab. */
const TAB_CLEARANCE = 56

/** Not `scrollIntoView`: that would scroll the boxes around the row too. */
function showActive(): void {
  void nextTick(() => {
    const tab = tabs.value?.$el.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
    const viewport = tab?.closest<HTMLElement>('[role="tablist"]')?.parentElement
    if (!tab || !viewport) return
    const box = tab.getBoundingClientRect()
    const view = viewport.getBoundingClientRect()
    const before = view.left + TAB_CLEARANCE - box.left
    const after = box.right + TAB_CLEARANCE - view.right
    if (before > 0) viewport.scrollLeft -= before
    else if (after > 0) viewport.scrollLeft += after
  })
}

useResizeObserver(
  () => tabs.value?.$el,
  () => {
    if (phone.value) {
      wrapped.value = false
      showActive()
      return
    }
    const list = tabs.value?.$el.querySelector<HTMLElement>('[role="tablist"]')
    const viewport = list?.parentElement
    if (!list || !viewport) return
    const start = Number.parseFloat(getComputedStyle(list).paddingInlineStart) || 0
    const needed = [...list.querySelectorAll<HTMLElement>('[role="tab"]')].reduce(
      (sum, tab) => sum + tab.offsetWidth,
      start,
    )
    wrapped.value = needed > viewport.clientWidth - previewGain(viewport) + 0.5
  },
)

// The panels are the one scroller of every tab: a new tab would open at the old tab's offset.
watch(active, () => {
  if (panels.value) panels.value.$el.scrollTop = 0
  if (phone.value) showActive()
})
useKeptScroll(computed(() => panels.value?.$el))
</script>

<template>
  <Tabs
    ref="tabs"
    v-model:value="active"
    class="editor-tabs"
    :class="{ 'editor-tabs--wrapped': wrapped }"
    lazy
    scrollable
  >
    <TabList :pt="{ tabList: { 'aria-label': t('shell.workspace.tabs') } }">
      <Tab
        v-for="tab in EDITOR_TABS"
        :key="tab.id"
        :value="tab.id"
        :data-tab="tab.id"
        :pt="{ root: { 'aria-keyshortcuts': `Control+${tab.shortcut}` } }"
      >
        {{ t(tab.labelKey) }}
      </Tab>
    </TabList>
    <slot name="above-panels" />
    <TabPanels ref="panels" class="editor-tabs__panels">
      <TabPanel v-for="tab in EDITOR_TABS" :key="tab.id" :value="tab.id" :data-panel="tab.id">
        <component :is="components[tab.id]" />
      </TabPanel>
    </TabPanels>
  </Tabs>
</template>

<style scoped>
.editor-tabs {
  /* Text tabs: the open one in ink (paper in dark) over a 2px rule, the others muted. One
     weight for all, so a tab keeps its width when it opens. */
  --p-tabs-active-bar-height: 2px;
  --p-tabs-tab-active-color: var(--rf-color-text);
  --p-tabs-active-bar-background: var(--rf-color-text);
  --p-tabs-tab-font-weight: var(--rf-font-weight-medium);
  /* The cards lie on the cool-white ground (blue-black in dark), not on a panel of their own
     colour; the tab strip stays on the panel. */
  --p-tabs-tabpanel-background: var(--rf-color-bg);

  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
}

/* All eight tabs fit beside the open preview at 1440 px. The same width everywhere keeps each
   tab in its place when a tab opens or closes the preview. */
.editor-tabs :deep([role='tab']) {
  padding-block: 0.6875rem;
  padding-inline: 0.5rem;
}

/* Where the side columns narrow (WorkspaceView), the tabs close up so that all eight still fit. */
@media (60rem <= width < 90rem) {
  .editor-tabs :deep([role='tab']) {
    padding-inline: 0.375rem;
  }
}

/* Two rows: the open tab carries its own rule, since PrimeVue's moving bar knows only one row.
   The rows break where they break beside the open preview, also on a tab that folds it. */
.editor-tabs--wrapped :deep(.p-tablist-tab-list) {
  flex-wrap: wrap;
  padding-inline-end: var(--workspace-preview-gain, 0rem);
}

.editor-tabs--wrapped :deep(.p-tablist-active-bar) {
  display: none;
}

.editor-tabs--wrapped :deep([role='tab']) {
  margin-bottom: 0;
  border-bottom: 2px solid transparent;
}

.editor-tabs--wrapped :deep([role='tab'][aria-selected='true']) {
  border-bottom-color: var(--rf-color-text);
}

/* The first label lines up with the panels' content. */
.editor-tabs :deep([role='tablist']) {
  padding-inline-start: 0.625rem;
}

/* The text of a tab keeps its padding; the row gets the height of a finger. */
:root[data-layout='phone'] .editor-tabs :deep([role='tab']) {
  min-width: var(--rf-touch-target);
  min-height: max(2.5rem, var(--rf-touch-target));
  padding-block: 0.375rem;
}

/* A size container: a tab can size itself by the panels' height. */
.editor-tabs__panels {
  container: editor-panels / size;
  flex: 1;
  min-height: 0;
  padding-bottom: 0;
  overflow: auto;
}

/* The side margin of the phone's other views. */
:root[data-layout='phone'] .editor-tabs__panels {
  padding-inline: var(--rf-space-3);
}

/* Firefox gives the scroller a Tab stop of its own; PrimeVue's panels have no outline. Inside, as
   the column around it clips. */
.editor-tabs__panels:focus-visible {
  outline: var(--p-focus-ring-width) var(--p-focus-ring-style) var(--p-focus-ring-color);
  outline-offset: calc(-1 * var(--p-focus-ring-width));
}

/* The bottom padding belongs to the panels, except the one that ends in the drawer. */
.editor-tabs__panels :deep([role='tabpanel']) {
  padding-bottom: 1.125rem;
}

.editor-tabs__panels :deep([data-panel='video']) {
  padding-bottom: 0;
}
</style>
