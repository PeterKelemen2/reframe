<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { platform } from '@/platform'
import { useSystemStore } from '@/stores/system'

/** The download server cannot be reached: what to do instead, with the archive to get elsewhere. */
defineProps<{
  /** The build whose download failed. */
  build?: { name: string; archiveUrl: string | null; sha256: string | null } | null
}>()

const { t } = useI18n()
const system = useSystemStore()
const desktop = computed(() => system.info?.mode === 'desktop')

async function openLink(link: string): Promise<void> {
  await platform.openExternal(link)
}
</script>

<template>
  <div class="download-offline" role="alert" data-field="offline">
    <p>{{ desktop ? t('settings.builds.offlineDesktop') : t('settings.builds.offlineWeb') }}</p>
    <i18n-t
      v-if="build?.archiveUrl"
      :keypath="
        build.sha256 ? 'settings.builds.offlineArchive' : 'settings.builds.offlineArchiveNoSum'
      "
      tag="p"
      data-field="offline-archive"
    >
      <template #build>{{ build.name }}</template>
      <template #url>
        <a
          :href="build.archiveUrl"
          target="_blank"
          rel="noopener noreferrer"
          @click.prevent="openLink(build.archiveUrl)"
          >{{ build.archiveUrl }}</a
        >
      </template>
      <template #sha256>
        <code>{{ build.sha256 }}</code>
      </template>
    </i18n-t>
  </div>
</template>

<style scoped>
.download-offline {
  display: grid;
  gap: var(--rf-space-2);
  padding: var(--rf-space-2) var(--rf-space-3);
  border: 1px solid var(--p-status-error-border-color);
  border-radius: var(--rf-radius-md);
  background: var(--p-status-error-background);
  color: var(--rf-color-text);
  overflow-wrap: anywhere;
}

.download-offline p {
  margin: 0;
}

.download-offline a {
  display: inline-block;
  min-height: 24px;
  line-height: 24px;
}

.download-offline code {
  font-family: var(--rf-font-mono);
}
</style>
