<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { TaskInfo } from '@/api/types'
import StatusDot from '@/components/base/StatusDot.vue'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { formatBytes } from '@/components/summary/format'

import BuildSources from './BuildSources.vue'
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
        <StatusDot
          v-if="state !== 'available'"
          tone="ok"
          :label="
            state === 'used' ? t('settings.toolBuilds.inUse') : t('settings.toolBuilds.installed')
          "
          show-label
          data-field="status"
        />
      </div>
      <p v-if="build.summary" class="available-build__text">{{ build.summary }}</p>
      <p class="available-build__facts" data-field="facts">{{ facts }}</p>
      <code class="available-build__version" data-field="version">{{ build.version }}</code>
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
    <div v-if="state === 'available' && build.size !== null" class="available-build__actions">
      <FocusSafeButton
        :label="t('settings.toolBuilds.installAndUse')"
        :aria-label="t('settings.toolBuilds.installAndUseOf', { version: name })"
        size="small"
        :disabled="disabled || locked"
        data-action="install-and-use"
        @click="$emit('install', true)"
      />
      <FocusSafeButton
        :label="t('settings.toolBuilds.installOnly')"
        :aria-label="t('settings.toolBuilds.installOnlyOf', { version: name })"
        size="small"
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
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--rf-space-2) var(--rf-space-4);
  align-items: start;
  padding-block: var(--rf-space-3);
  border-top: 1px solid var(--rf-color-border);
}

.available-build:first-child {
  border-top: 0;
}

.available-build__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--rf-space-1);
  overflow-wrap: anywhere;
}

.available-build__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-1) var(--rf-space-3);
}

.available-build__name {
  min-width: 0;
  margin: 0;
  font-size: inherit;
  font-weight: var(--rf-font-weight-medium);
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

.available-build__label,
.available-build__facts,
.available-build__version {
  color: var(--rf-color-text-muted);
}

.available-build__notes {
  display: grid;
  gap: var(--rf-space-1);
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

:root[data-layout='phone'] .available-build {
  grid-template-columns: minmax(0, 1fr);
}
</style>
