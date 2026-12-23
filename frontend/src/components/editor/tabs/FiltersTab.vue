<script setup lang="ts">
import Drawer from 'primevue/drawer'
import { computed, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import ColourBox from '@/components/filters/ColourBox.vue'
import FilterHelp from '@/components/filters/FilterHelp.vue'
import FilterRow from '@/components/filters/FilterRow.vue'
import { filtersInOrder } from '@/components/filters/filters'
import { useCustomCheck } from '@/components/filters/useCustomCheck'
import { focusLost } from '@/components/shell/focus'
import { useJobSource } from '@/components/summary/useJobSource'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { useEditorStore } from '@/stores/editor'
import { useSystemStore } from '@/stores/system'

const { t } = useI18n()
const editor = useEditorStore()
const system = useSystemStore()
const checks = useCustomCheck()
const { source } = useJobSource()
const phone = usePhoneLayout()
const helpId = `${useId()}-help`
/** A phone's help: a panel from the right, as Help is. */
const helpOpen = ref(false)

const filters = computed(() => filtersInOrder(system.definitions))
const noVideo = computed(() => source.value !== null && (source.value.video ?? []).length === 0)
const passthrough = computed(() => editor.job?.video?.passthrough === true)
const disabled = computed(() => noVideo.value || passthrough.value)
const selectedId = ref<string | null>(null)
const selected = computed(
  () => filters.value.find((filter) => filter.id === selectedId.value) ?? filters.value[0] ?? null,
)

let opener: Element | null = null

function showHelp(id: string): void {
  opener = document.activeElement
  selectedId.value = id
  helpOpen.value = true
}
function helpClosed(): void {
  if (focusLost() && opener instanceof HTMLElement) opener.focus()
  opener = null
}
// A window that became wide has the help beside the list.
watch(phone, () => (helpOpen.value = false))
</script>

<template>
  <section class="editor-tab filters-tab" data-tab="filters">
    <p v-if="editor.job === null" class="filters-tab__empty" data-state="empty">
      {{ editor.loading ? t('filters.loading') : t('filters.noJob') }}
    </p>
    <template v-else>
      <p v-if="noVideo" class="filters-tab__note" data-note="no-video">
        {{ t('filters.noVideo') }}
      </p>
      <p v-else-if="passthrough" class="filters-tab__note" data-note="passthrough">
        {{ t('filters.passthrough') }}
      </p>
      <div class="filters-tab__columns">
        <div class="filters-tab__list" role="group" :aria-label="t('filters.list')">
          <FilterRow
            v-for="filter in filters"
            :key="filter.id"
            :filter="filter"
            :selected="filter.id === selected?.id"
            :disabled="disabled"
            :check="checks.of(filter.id, editor.job.filters?.[filter.id]?.custom ?? '')"
            @select="selectedId = filter.id"
            @help="showHelp(filter.id)"
            @typed="checks.changed(filter.id, $event)"
          >
            <ColourBox v-if="filter.id === 'colorspace'" :filter="filter" :disabled="disabled" />
          </FilterRow>
        </div>
        <FilterHelp
          v-if="selected !== null && !phone"
          class="filters-tab__help"
          :filter="selected"
        />
      </div>
      <Drawer
        v-if="selected !== null && phone"
        v-model:visible="helpOpen"
        position="right"
        class="filter-help-panel"
        :pt="{
          root: { 'aria-labelledby': helpId },
          // Nothing in it takes the focus, so the text itself does: the keyboard scrolls it.
          content: { tabindex: 0, role: 'region', 'aria-labelledby': helpId },
        }"
        @after-hide="helpClosed"
      >
        <template #header>
          <h2 :id="helpId" class="filters-tab__help-title">{{ selected.label }}</h2>
        </template>
        <FilterHelp :filter="selected" untitled />
      </Drawer>
    </template>
  </section>
</template>

<style scoped>
.filters-tab {
  container: filters-tab / inline-size;
  display: grid;
  gap: var(--rf-space-4);
  padding: var(--rf-space-4);
}

.filters-tab__empty {
  margin: 0;
  color: var(--rf-color-text-muted);
}

.filters-tab__note {
  margin: 0;
  padding: var(--rf-space-2) var(--rf-space-3);
  border: 1px solid var(--p-status-info-border-color);
  border-radius: var(--rf-radius-md);
  background: var(--p-status-info-background);
  color: var(--rf-color-text);
}

.filters-tab__columns {
  display: grid;
  align-items: start;
  gap: var(--rf-space-4);
}

/* The help stays beside the list down to the width the tab has next to the open preview. */
@container filters-tab (width >= 34rem) {
  .filters-tab__columns {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.filters-tab__list {
  display: grid;
  gap: var(--rf-space-1);
}

/* The help stays in view while the list scrolls past it. */
.filters-tab__help {
  position: sticky;
  top: 0;
}

:root[data-layout='phone'] .filters-tab {
  padding: var(--rf-space-1) 0 0;
}

.filters-tab__help-title {
  margin: 0;
  font-size: var(--rf-text-heading);
  line-height: var(--rf-line-height-tight);
}
</style>

<!-- Not scoped: PrimeVue sets the drawer's width and padding. -->
<style>
.p-drawer-right .filter-help-panel.p-drawer {
  width: 100vw;
  height: 100dvh;
  border-width: 0;
}

.filter-help-panel .p-drawer-header {
  padding: calc(var(--rf-space-3) + var(--rf-safe-top))
    calc(var(--rf-space-3) + var(--rf-safe-right)) var(--rf-space-3)
    calc(var(--rf-space-4) + var(--rf-safe-left));
  border-bottom: 1px solid var(--rf-color-border);
}

.filter-help-panel .p-drawer-content:focus-visible {
  outline-offset: calc(-1 * var(--p-focus-ring-width));
}

.filter-help-panel .p-drawer-content {
  padding: var(--rf-space-4) calc(var(--rf-space-4) + var(--rf-safe-right))
    calc(var(--rf-space-4) + var(--rf-safe-bottom)) calc(var(--rf-space-4) + var(--rf-safe-left));
}
</style>
