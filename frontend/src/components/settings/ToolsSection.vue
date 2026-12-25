<script setup lang="ts">
import { RefreshCw, TriangleAlert } from '@lucide/vue'
import Button from 'primevue/button'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { EncoderStatus } from '@/api/types'
import Section from '@/components/base/Section.vue'
import { useSystemStore } from '@/stores/system'

import BuildManager from './BuildManager.vue'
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

    <div class="tools-section__rows">
      <ToolRow v-for="tool in tools" :key="tool.name" :tool="tool" :mode="mode" :locked="locked" />
    </div>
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

.tools-section__rows {
  display: grid;
}
</style>
