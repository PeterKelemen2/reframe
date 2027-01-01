<script setup lang="ts">
import { ChevronDown, RefreshCw, TriangleAlert } from '@lucide/vue'
import Button from 'primevue/button'
import { computed, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { EncoderStatus } from '@/api/types'
import Fold from '@/components/base/Fold.vue'
import Section from '@/components/base/Section.vue'
import { useSystemStore } from '@/stores/system'

import BuildManager from './BuildManager.vue'
import SettingsPart from './SettingsPart.vue'
import ToolRow from './ToolRow.vue'
import { TOOL_NAMES, type ToolInfo } from './tools'
import { useBundledTools } from './useBundledTools'
import { useSettingsLocked } from './useSetting'

const { t } = useI18n()
const system = useSystemStore()
const locked = useSettingsLocked()
const { fetching, switching } = useBundledTools()

const tools = computed<ToolInfo[]>(() => {
  const set = system.info?.tools
  return set ? TOOL_NAMES.map((name) => set[name]) : []
})
const mode = computed(() => system.info?.mode ?? 'web')

const programsId = useId()
const programsOpen = ref(false)
// Only opens: a repair must not fold its own result away.
watch(
  () => tools.value.some((tool) => tool.status !== 'found'),
  (problem) => {
    if (problem) programsOpen.value = true
  },
  { immediate: true },
)

const checking = ref(false)
/** Encoders that another FFmpeg build or a driver update can make available. */
const mismatched = computed<EncoderStatus[]>(() =>
  Object.values(system.capabilities?.encoders ?? {}).filter(
    (status) => status.build_mismatch && status.state === 'unavailable',
  ),
)

async function checkAgain(): Promise<void> {
  checking.value = true
  try {
    await system.rescanTools()
    await system.loadInstalled()
  } catch (error) {
    // The API client has shown it as a toast.
    if (!(error instanceof ApiError)) throw error
  } finally {
    checking.value = false
  }
}
</script>

<template>
  <Section :title="t('settings.tools.title')">
    <template #actions>
      <Button
        :label="t('settings.tools.checkAgain')"
        severity="secondary"
        outlined
        size="small"
        :loading="checking"
        :disabled="fetching || switching"
        data-action="check-again"
        @click="checkAgain"
      >
        <template #icon>
          <RefreshCw :size="16" aria-hidden="true" />
        </template>
      </Button>
    </template>

    <p class="tools-section__intro">{{ t('settings.tools.intro') }}</p>
    <section
      v-if="mismatched.length > 0"
      class="tools-section__mismatch"
      :aria-label="t('settings.tools.mismatchTitle')"
      data-field="mismatch-notice"
    >
      <TriangleAlert class="tools-section__mismatch-icon" :size="18" aria-hidden="true" />
      <div class="tools-section__mismatch-body">
        <p class="tools-section__mismatch-title">{{ t('settings.tools.mismatchTitle') }}</p>
        <ul class="tools-section__mismatch-list">
          <li v-for="status in mismatched" :key="status.id" :data-encoder="status.id">
            <code>{{ status.id }}</code>: {{ status.reason }}
          </li>
        </ul>
        <p class="tools-section__mismatch-help">{{ t('settings.tools.mismatchHelp') }}</p>
      </div>
    </section>
    <BuildManager />

    <SettingsPart
      class="tools-section__programs"
      :description="t('settings.tools.programsIntro')"
      :aria-label="t('settings.tools.programsTitle')"
      :folded="!programsOpen"
    >
      <template #title>
        <h3>
          <button
            type="button"
            class="tools-section__toggle"
            :aria-expanded="programsOpen"
            :aria-controls="programsId"
            data-action="toggle-programs"
            @click="programsOpen = !programsOpen"
          >
            {{ t('settings.tools.programsTitle') }}
          </button>
        </h3>
      </template>
      <template #actions>
        <ChevronDown
          class="tools-section__chevron"
          :class="{ 'tools-section__chevron--open': programsOpen }"
          :size="18"
          aria-hidden="true"
        />
      </template>
      <Fold>
        <div v-show="programsOpen" :id="programsId">
          <ToolRow
            v-for="tool in tools"
            :key="tool.name"
            :tool="tool"
            :mode="mode"
            :locked="locked"
          />
        </div>
      </Fold>
    </SettingsPart>
  </Section>
</template>

<style scoped>
.tools-section__intro {
  margin: 0;
  color: var(--rf-color-text-muted);
}

.tools-section__mismatch {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--rf-space-2);
  padding: var(--rf-space-3) var(--rf-space-4);
  border: 1px solid var(--p-status-warn-border-color);
  border-radius: var(--rf-radius-md);
  background: var(--p-status-warn-background);
  color: var(--rf-color-text);
}

.tools-section__mismatch-icon {
  margin-top: 0.1em;
  color: var(--p-status-warn-color);
}

.tools-section__mismatch-body {
  display: grid;
  gap: var(--rf-space-1);
  min-width: 0;
}

.tools-section__mismatch-title,
.tools-section__mismatch-help {
  margin: 0;
}

.tools-section__mismatch-title {
  font-weight: var(--rf-font-weight-medium);
}

.tools-section__mismatch-list {
  margin: 0;
  padding-inline-start: var(--rf-space-4);
  overflow-wrap: anywhere;
}

.tools-section__mismatch-list code {
  font-family: var(--rf-font-mono);
}

.tools-section__programs {
  margin-top: var(--rf-space-3);
}

.tools-section__toggle {
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--rf-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
}

/* The whole header is the button's target. */
.tools-section__toggle::after {
  position: absolute;
  inset: 0;
  content: '';
}

.tools-section__chevron {
  flex: none;
  color: var(--rf-color-text-muted);
  transition: transform var(--rf-duration) ease;
}

.tools-section__chevron--open {
  transform: rotate(180deg);
}
</style>
