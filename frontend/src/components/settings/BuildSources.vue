<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { platform } from '@/platform'

/** Where a build's source code and its archive are, folded. */
defineProps<{
  sourceLinks: string[]
  archiveUrl: string | null
  sha256: string | null
  /** The build's name for screen readers, where a list has more than one of these. */
  of?: string
}>()

const { t } = useI18n()
const opened = ref(false)

async function openLink(link: string): Promise<void> {
  await platform.openExternal(link)
}
</script>

<template>
  <details
    v-if="sourceLinks.length > 0 || archiveUrl"
    class="build-sources"
    @toggle="opened = ($event.target as HTMLDetailsElement).open"
  >
    <summary>
      {{ t('settings.builds.sources') }}<span v-if="of" class="rf-sr-only">: {{ of }}</span>
    </summary>
    <!-- Links in a closed details element are unreachable Tab stops to the a11y gate. -->
    <template v-if="opened">
      <ul v-if="sourceLinks.length > 0" class="build-sources__links">
        <li v-for="link in sourceLinks" :key="link">
          <a
            :href="link"
            target="_blank"
            rel="noopener noreferrer"
            @click.prevent="openLink(link)"
            >{{ link }}</a
          >
        </li>
      </ul>
      <dl v-if="archiveUrl" class="build-sources__archive">
        <dt>{{ t('settings.builds.archive') }}</dt>
        <dd>
          <a
            :href="archiveUrl"
            target="_blank"
            rel="noopener noreferrer"
            data-field="archive-url"
            @click.prevent="openLink(archiveUrl)"
            >{{ archiveUrl }}</a
          >
        </dd>
        <template v-if="sha256">
          <dt>{{ t('settings.builds.sha256') }}</dt>
          <dd>
            <code data-field="archive-sha256">{{ sha256 }}</code>
          </dd>
        </template>
      </dl>
    </template>
  </details>
</template>

<style scoped>
.build-sources {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.build-sources__links {
  display: grid;
  gap: var(--rf-space-1);
  margin: var(--rf-space-1) 0 0;
  padding-inline-start: var(--rf-space-4);
  overflow-wrap: anywhere;
}

.build-sources a {
  display: inline-block;
  min-height: 24px;
  line-height: 24px;
}

.build-sources__archive {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--rf-space-1) var(--rf-space-2);
  margin: var(--rf-space-1) 0 0;
  padding-inline-start: var(--rf-space-4);
  overflow-wrap: anywhere;
}

.build-sources__archive dd {
  margin: 0;
}

.build-sources__archive code {
  font-family: var(--rf-font-mono);
}

/* The labels above their values: beside them, an address is a few letters wide. */
:root[data-layout='phone'] .build-sources__archive {
  grid-template-columns: minmax(0, 1fr);
}
</style>
