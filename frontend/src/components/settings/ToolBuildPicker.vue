<script setup lang="ts">
import { Download, LoaderCircle } from '@lucide/vue'
import RadioButton from 'primevue/radiobutton'
import { computed, onMounted, ref, shallowRef, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { Schemas, ValidationIssue } from '@/api/types'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { formatBytes } from '@/components/summary/format'
import { useSystemStore } from '@/stores/system'

import BuildSources from './BuildSources.vue'
import DownloadOffline from './DownloadOffline.vue'
import InstallFile from './InstallFile.vue'
import RefusalList from './RefusalList.vue'
import { originText, type ToolInfo } from './tools'
import { type InstallOutcome, useBundledTools } from './useBundledTools'

type ToolBuildOffer = Schemas['ToolBuildOffer']

/**
 * The offered FFmpeg builds with their licence and source, *Download* and *Install from file*.
 * After a download that cannot reach the server it says so and points to the alternatives.
 */
const { t, n } = useI18n()
const system = useSystemStore()
const { fetching, fetchTask, install } = useBundledTools()
const id = useId()

const offers = computed<ToolBuildOffer[]>(() => system.builds?.builds ?? [])
const installed = computed(() => system.builds?.installed ?? null)
const chosen = ref<string | null>(null)
const downloading = ref(false)
const offline = ref(false)
/** The build whose download could not reach the server: its archive, to get elsewhere. */
const offlineOffer = shallowRef<ToolBuildOffer | null>(null)
const issues = shallowRef<ValidationIssue[]>([])
const shadowedBy = shallowRef<ToolInfo | null>(null)

const busy = computed(() => fetching.value || downloading.value)
const chosenOffer = computed(() => offers.value.find((offer) => offer.name === chosen.value))

function preselect(): void {
  if (chosenOffer.value !== undefined) return
  const usable = offers.value.filter((offer) => offer.size !== null && offer.size !== undefined)
  const wanted = [installed.value?.name, 'default']
  chosen.value =
    wanted.map((name) => usable.find((offer) => offer.name === name)).find(Boolean)?.name ??
    usable[0]?.name ??
    null
}
watch(offers, preselect, { immediate: true })

async function load(): Promise<void> {
  try {
    await system.loadBuilds()
  } catch (error) {
    // The API client has shown it as a toast; the list stays empty.
    if (!(error instanceof ApiError)) throw error
  }
}
onMounted(load)
// A download that the server or another front end ran changes the installed build.
watch(fetchTask, (now, before) => {
  if (before && !now) void load()
})

function sizeOf(offer: ToolBuildOffer): string | null {
  return typeof offer.size === 'number' ? formatBytes(offer.size, t, n) : null
}

function clear(): void {
  system.clearBuildResults()
  offline.value = false
  offlineOffer.value = null
  issues.value = []
  shadowedBy.value = null
}

function show(outcome: InstallOutcome): void {
  issues.value = outcome.issues
  shadowedBy.value = outcome.shadowedBy
}

async function download(): Promise<void> {
  if (busy.value || chosen.value === null) return
  downloading.value = true
  clear()
  try {
    const outcome = await install({ build: chosen.value }, { showsOffline: true })
    offline.value = outcome.offline
    if (outcome.offline) offlineOffer.value = chosenOffer.value ?? null
    show(outcome)
  } finally {
    downloading.value = false
  }
}
</script>

<template>
  <div class="build-picker" data-component="build-picker">
    <fieldset class="build-picker__builds">
      <legend class="build-picker__legend">{{ t('settings.builds.legend') }}</legend>
      <p v-if="offers.length === 0" class="build-picker__muted" data-field="no-builds">
        {{ system.builds === null ? t('settings.builds.loading') : t('settings.builds.none') }}
      </p>
      <div
        v-for="offer in offers"
        :key="offer.name"
        class="build-picker__build"
        :data-build="offer.name"
      >
        <RadioButton
          v-model="chosen"
          :input-id="`${id}-${offer.name}`"
          :name="`${id}-build`"
          :value="offer.name"
          :disabled="sizeOf(offer) === null"
        />
        <div class="build-picker__body">
          <label :for="`${id}-${offer.name}`" class="build-picker__label">
            <span class="build-picker__name">{{ offer.label }}</span>
            <code class="build-picker__id">{{ offer.name }}</code>
            <span
              v-if="installed?.name === offer.name"
              class="build-picker__installed"
              data-field="installed"
              >{{ t('settings.builds.installed') }}</span
            >
          </label>
          <p class="build-picker__summary">{{ offer.summary }}</p>
          <p class="build-picker__facts" data-field="facts">
            {{
              sizeOf(offer) === null
                ? t('settings.builds.factsNoArchive', {
                    version: offer.release_version,
                    license: offer.license,
                  })
                : t('settings.builds.facts', {
                    version: offer.release_version,
                    size: sizeOf(offer),
                    license: offer.license,
                  })
            }}
          </p>
          <BuildSources
            :source-links="offer.source_links ?? []"
            :archive-url="offer.archive_url ?? null"
            :sha256="offer.sha256 ?? null"
          />
        </div>
      </div>
    </fieldset>

    <DownloadOffline
      v-if="offline"
      :build="
        offlineOffer && {
          name: t('settings.builds.buildName', {
            label: offlineOffer.label,
            name: offlineOffer.name,
          }),
          archiveUrl: offlineOffer.archive_url ?? null,
          sha256: offlineOffer.sha256 ?? null,
        }
      "
    />
    <RefusalList :issues="issues" />
    <p v-if="shadowedBy" class="build-picker__muted" role="status" data-field="shadowed">
      {{
        t('settings.builds.shadowed', {
          path: shadowedBy.path,
          origin: originText(shadowedBy, t),
        })
      }}
    </p>

    <div class="build-picker__actions">
      <FocusSafeButton
        class="build-picker__download"
        :label="t('settings.builds.download')"
        :disabled="busy || chosenOffer === undefined"
        data-action="download"
        @click="download"
      >
        <template #icon>
          <LoaderCircle
            v-if="downloading"
            class="build-picker__spin"
            :size="18"
            aria-hidden="true"
          />
          <Download v-else :size="18" aria-hidden="true" />
        </template>
      </FocusSafeButton>
      <InstallFile :disabled="busy" @start="clear" @installed="show" />
    </div>
  </div>
</template>

<style scoped>
.build-picker {
  display: grid;
  gap: var(--rf-space-3);
}

.build-picker__builds {
  display: grid;
  gap: var(--rf-space-3);
  /* A fieldset is as wide as its content unless told otherwise. */
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.build-picker__legend {
  padding: 0;
  margin-bottom: var(--rf-space-2);
  font-weight: var(--rf-font-weight-medium);
}

.build-picker__build {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--rf-space-2);
  align-items: start;
}

.build-picker__body {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  overflow-wrap: anywhere;
  gap: var(--rf-space-1);
}

.build-picker__label {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--rf-space-2);
}

.build-picker__name {
  font-weight: var(--rf-font-weight-medium);
}

.build-picker__id {
  font-family: var(--rf-font-mono);
  font-size: var(--rf-font-size-sm);
  color: var(--rf-color-text-muted);
}

.build-picker__installed {
  font-size: var(--rf-font-size-sm);
  color: var(--p-status-ok-color);
}

.build-picker__summary,
.build-picker__facts,
.build-picker__muted {
  margin: 0;
}

.build-picker__facts,
.build-picker__muted {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.build-picker__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

.build-picker__spin {
  animation: build-picker-spin 1s linear infinite;
}

@keyframes build-picker-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
