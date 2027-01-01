<script setup lang="ts">
import { Download } from '@lucide/vue'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { TaskInfo } from '@/api/types'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { formatBytes } from '@/components/summary/format'

import BuildSources from './BuildSources.vue'
import BuildStatus from './BuildStatus.vue'
import DownloadOffline from './DownloadOffline.vue'
import { type AvailableToolBuild, formatDay } from './toolBuilds'
import ToolTaskProgress from './ToolTaskProgress.vue'
import type { InstallOutcome } from './useBundledTools'

/** One build that can be installed: what it is, its known problems, and its two installs. */
const props = defineProps<{
  build: AvailableToolBuild
  /** Its short name. */
  name: string
  state: 'available' | 'installed' | 'used'
  /** This front end installs it now. */
  installing: boolean
  task: TaskInfo | null
  /** The last install of it, which failed. */
  failed: InstallOutcome | null
  /** An install or a switch runs. */
  disabled: boolean
  /** The settings are read-only: it can only be installed. */
  locked: boolean
}>()
defineEmits<{ install: [use: boolean] }>()

const { t, n, locale } = useI18n()

const title = computed(() => t('settings.toolBuilds.name', { version: props.name }))
const facts = computed(() => {
  const { build } = props
  const license = build.license
  const date = build.date === null ? null : formatDay(build.date, locale.value)
  if (build.size === null) return t('settings.toolBuilds.noArchive', { license })
  const size = formatBytes(build.size, t, n)
  return date === null
    ? t('settings.toolBuilds.downloadNoDate', { size, license })
    : t('settings.toolBuilds.download', { date, size, license })
})
</script>

<template>
  <li
    class="available-build"
    :data-available-id="build.id"
    :data-build="build.offer?.name"
    :data-state="state"
  >
    <div class="available-build__body">
      <div class="available-build__head">
        <h5 class="available-build__name">{{ title }}</h5>
        <span v-if="build.offer" class="available-build__label" data-field="label">{{
          build.offer.label
        }}</span>
      </div>
      <p v-if="build.summary" class="available-build__text">{{ build.summary }}</p>
      <div class="available-build__about">
        <p class="available-build__facts" data-field="facts">{{ facts }}</p>
        <code class="available-build__version" data-field="version">{{ build.version }}</code>
      </div>
      <ul v-if="build.notes.length > 0" class="available-build__notes" data-field="notes">
        <li v-for="note in build.notes" :key="note.text">
          {{ note.text }}
          <template v-if="note.nvenc_tested_driver">{{
            t('settings.toolBuilds.nvencDriver', { driver: note.nvenc_tested_driver })
          }}</template>
        </li>
      </ul>
      <BuildSources
        :source-links="build.sourceLinks"
        :archive-url="build.archiveUrl"
        :sha256="build.sha256"
        :of="title"
      />
      <ToolTaskProgress v-if="installing" :task="task" :label="t('settings.tools.downloading')" />
      <DownloadOffline
        v-if="failed?.offline"
        :build="{ name: title, archiveUrl: build.archiveUrl, sha256: build.sha256 }"
      />
      <p
        v-else-if="failed?.failure"
        class="available-build__failure"
        role="alert"
        data-field="failure"
        :data-code="failed.failure.code"
      >
        {{ t('settings.toolBuilds.failed', { reason: failed.failure.message }) }}
      </p>
    </div>
    <BuildStatus
      v-if="state !== 'available'"
      :tone="state === 'used' ? 'ok' : 'off'"
      :label="
        state === 'used' ? t('settings.toolBuilds.inUse') : t('settings.toolBuilds.installed')
      "
    />
    <div v-else-if="build.size !== null" class="available-build__actions">
      <FocusSafeButton
        :label="t('settings.toolBuilds.installAndUse')"
        :aria-label="t('settings.toolBuilds.installAndUseOf', { version: name })"
        :disabled="disabled || locked"
        data-action="install-and-use"
        @click="$emit('install', true)"
      >
        <template #icon>
          <Download :size="18" aria-hidden="true" />
        </template>
      </FocusSafeButton>
      <FocusSafeButton
        :label="t('settings.toolBuilds.installOnly')"
        :aria-label="t('settings.toolBuilds.installOnlyOf', { version: name })"
        severity="secondary"
        outlined
        :disabled="disabled"
        data-action="install-only"
        @click="$emit('install', false)"
      />
    </div>
  </li>
</template>

<style scoped>
.available-build {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-3) var(--rf-space-4);
  padding: var(--rf-space-3) var(--rf-space-4);
  border-top: 1px solid var(--rf-color-border);
}

.available-build[data-state='used'] {
  background: var(--p-highlight-background);
}

.available-build__body {
  display: flex;
  flex: 1 1 20rem;
  flex-direction: column;
  gap: var(--rf-space-1);
  min-width: 0;
  overflow-wrap: anywhere;
}

.available-build__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-1) var(--rf-space-2);
}

.available-build__name {
  min-width: 0;
  margin: 0;
  font-size: inherit;
  font-weight: var(--rf-font-weight-bold);
}

.available-build__label {
  padding: 0 var(--rf-space-2);
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-sm);
  font-size: var(--rf-font-size-xs);
  font-weight: var(--rf-font-weight-medium);
  line-height: 1.25rem;
}

.available-build__about {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--rf-space-4);
}

.available-build__text,
.available-build__facts,
.available-build__failure {
  margin: 0;
}

.available-build__facts,
.available-build__notes,
.available-build__version,
.available-build__failure {
  font-size: var(--rf-font-size-sm);
}

.available-build__facts,
.available-build__version {
  color: var(--rf-color-text-muted);
}

.available-build__notes {
  margin: 0;
  padding-inline-start: var(--rf-space-4);
}

.available-build__failure {
  color: var(--p-status-error-color);
}

.available-build__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

:root[data-layout='phone'] .available-build__actions {
  flex: 1 1 100%;
}

:root[data-layout='phone'] .available-build__actions :deep(.p-button) {
  flex: 1 1 auto;
}
</style>
