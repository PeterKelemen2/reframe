<script lang="ts">
/** One read for all the failed jobs that show the hint at once. */
let reading = false
</script>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'

import { ApiError } from '@/api/client'
import { useSystemStore } from '@/stores/system'

/**
 * For an NVENC encoder whose driver is too old for the FFmpeg in use: the builds of an older
 * FFmpeg whose NVENC was tried, and a link to the list. Nothing when there is none.
 */
const props = defineProps<{ encoder: string }>()

const { t } = useI18n()
const system = useSystemStore()

const wanted = computed(() => {
  const status = system.encoderStatus(props.encoder)
  // AV1 is left out: the builds were tried with H.264 and H.265, and FFmpeg 7.1 has no av1_nvenc.
  return (
    props.encoder.endsWith('_nvenc') &&
    props.encoder !== 'av1_nvenc' &&
    status?.build_mismatch === true &&
    status.build_mismatch_cause === 'driver'
  )
})

/** `9.1` as a number that orders it before `10.0`. */
function order(branch: string): number {
  const [major = 0, minor = 0] = branch.split('.').map(Number)
  return major * 1000 + minor
}

const builds = computed(() => {
  const used = system.info?.tools.ffmpeg.release_series
  if (!wanted.value || !used) return []
  return (system.builds?.nvenc_tested ?? []).filter((build) => order(build.branch) < order(used))
})

async function load(): Promise<void> {
  if (reading) return
  reading = true
  try {
    await system.loadBuilds()
  } catch (error) {
    // The API client has shown the problem as a toast.
    if (!(error instanceof ApiError)) throw error
  } finally {
    reading = false
  }
}

watch(
  () => wanted.value && system.builds === null,
  (missing) => {
    if (missing) void load()
  },
  { immediate: true },
)
</script>

<template>
  <div v-if="builds.length > 0" class="nvenc-builds" data-field="nvenc-builds">
    <ul class="nvenc-builds__list" :aria-label="t('video.nvencBuilds.label')">
      <li v-for="build in builds" :key="build.id" :data-nvenc-build="build.id">
        {{
          t('video.nvencBuilds.item', {
            branch: build.branch,
            id: build.id,
            driver: build.driver,
          })
        }}
      </li>
    </ul>
    <RouterLink class="nvenc-builds__link" :to="{ name: 'settings', hash: '#tools-available' }">
      {{ t('video.nvencBuilds.link') }}
    </RouterLink>
  </div>
</template>

<style scoped>
.nvenc-builds {
  display: grid;
  justify-items: start;
  gap: var(--rf-space-1);
  min-width: 0;
}

.nvenc-builds__list {
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-wrap: anywhere;
}

.nvenc-builds__link {
  display: inline-flex;
  align-items: center;
  min-height: var(--rf-touch-target);
}
</style>
