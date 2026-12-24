<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import type { Fix, Schemas, ValidationIssue } from '@/api/types'
import { focusLost } from '@/components/shell/focus'
import { formatList } from '@/components/shell/format'
import { useQueueStore } from '@/stores/queue'
import { useSettingsStore } from '@/stores/settings'
import { useSystemStore } from '@/stores/system'

import AvailableBuilds from './AvailableBuilds.vue'
import BuildNotice from './BuildNotice.vue'
import DownloadOffline from './DownloadOffline.vue'
import InstalledBuilds from './InstalledBuilds.vue'
import InstallFile from './InstallFile.vue'
import RefusalList from './RefusalList.vue'
import { type AvailableToolBuild, buildNames, fromOffer } from './toolBuilds'
import { originText, setByEnvironment, TOOL_NAMES } from './tools'
import ToolTaskProgress from './ToolTaskProgress.vue'
import {
  type BuildFailure,
  errorIssue,
  type InstallOutcome,
  useBundledTools,
} from './useBundledTools'
import { useSettingsLocked } from './useSetting'

/** The installed FFmpeg builds, *Install from file*, and the builds that can be installed. */
const { t, locale } = useI18n()
const system = useSystemStore()
const settings = useSettingsStore()
const queue = useQueueStore()
const locked = useSettingsLocked()
const { fetching, fetchTask, switching, switchTask, install, switchTo, remove } = useBundledTools()

const heading = useTemplateRef<HTMLElement>('heading')
const installedList = useTemplateRef('installedList')
const noticeBox = useTemplateRef('noticeBox')

const loadFailed = ref(false)
/** Where the user asked for an install: its progress and its failure show there. */
type Place = 'installed' | 'available'
const installing = shallowRef<{ id: string; at: Place } | null>(null)
const failed = shallowRef<{
  build: AvailableToolBuild
  at: Place
  outcome: InstallOutcome
} | null>(null)
const availableOpen = ref(false)
const busyId = ref<string | null>(null)
const removing = ref(false)
const refusal = shallowRef<{ id: string; why: BuildFailure } | null>(null)
/** What the server refused when the Settings paths were removed after an install. */
const pathIssues = shallowRef<ValidationIssue[]>([])

const installed = computed(() => system.installedBuilds ?? [])
const issues = computed<ValidationIssue[]>(() => {
  const shown = [...pathIssues.value]
  const why = failedHere.value?.outcome.offline ? null : failedHere.value?.outcome.failure
  if (why) {
    shown.push(errorIssue(t('settings.toolBuilds.failed', { reason: why.message }), why.code))
  }
  const { id, why: refused } = refusal.value ?? {}
  // The build that it is about has gone from the list.
  if (refused && !installed.value.some((build) => build.id === id)) {
    shown.push(...refused.issues)
  }
  return shown
})
const names = computed(() => buildNames(installed.value, locale.value))
const installDisabled = computed(
  () => fetching.value || switching.value || installing.value !== null || busyId.value !== null,
)
/** The row of the list shows it, unless there is no such row on screen. */
const inList = (at: Place | undefined) => at === 'available' && availableOpen.value
const failedHere = computed(() =>
  failed.value !== null && !inList(failed.value.at) ? failed.value : null,
)
const useDisabled = computed(() => locked.value || switching.value || busyId.value !== null)

/** What decides the FFmpeg in use before any build does. */
const override = computed<string | null>(() => {
  const set = system.info?.tools
  if (set === undefined) return null
  const variables = TOOL_NAMES.map((name) => set[name])
    .filter(setByEnvironment)
    .map((tool) => tool.env_var ?? '')
  if (variables.length > 0) {
    const list = formatList(variables, locale.value, 'and')
    return t('settings.toolBuilds.overriddenEnv', { variables: list }, variables.length)
  }
  const paths = TOOL_NAMES.filter((name) => settings.settings?.tools?.[name])
  if (paths.length === 0) return null
  return t('settings.toolBuilds.overriddenPath', {
    tools: formatList(paths, locale.value, 'and'),
  })
})

async function load(): Promise<void> {
  loadFailed.value = false
  try {
    await Promise.all([system.loadInstalled(), system.loadBuilds()])
  } catch (error) {
    // The API client has shown it as a toast.
    if (!(error instanceof ApiError)) throw error
    loadFailed.value = system.installedBuilds === null
  }
}
onMounted(load)

/** The jobs that hold a build. */
const activeJobs = computed(() =>
  queue.jobs.filter((job) => job.state === 'running' || job.state === 'paused').map(({ id }) => id),
)
// Another front end, a job or the command line can change who uses a build, or the builds.
watch(
  () => [
    activeJobs.value.join(),
    system.info?.tools.ffmpeg.build_id,
    system.info?.tools.ffprobe.build_id,
    fetchTask.value === null,
  ],
  () => {
    if (installing.value === null && busyId.value === null) void load()
  },
)

const notice = computed(() => {
  const shown = system.buildNotice
  if (shown === null) return null
  const before = installed.value.find((build) => build.id === shown.previous && !build.problem)
  return {
    shown,
    name: names.value.get(shown.id) ?? shown.version ?? shown.id,
    previous: before ? { id: before.id, name: names.value.get(before.id) ?? before.id } : null,
  }
})

function clear(): void {
  system.buildNotice = null
  failed.value = null
  refusal.value = null
  pathIssues.value = []
}

/** To the result, when the button that asked for it has gone or still has the focus. */
async function focusNotice(from: Element | null): Promise<void> {
  await nextTick()
  if (focusLost() || document.activeElement === from) noticeBox.value?.focus()
}

function showSwitch(
  id: string,
  change: Schemas['ToolBuildSwitch'] | null,
  extra: { version?: string; used?: boolean; notUsed?: string | null; jobs: boolean },
): void {
  system.buildNotice = {
    id,
    version: extra.version ?? null,
    used: extra.used ?? true,
    previous: change?.previous ?? null,
    lostEncoders: change?.lost_encoders ?? [],
    notSaved: change?.not_saved ?? null,
    notUsed: extra.notUsed ?? null,
    jobsKeep: change !== null && extra.jobs,
  }
}

async function showInstall(outcome: InstallOutcome, use: boolean, jobs: boolean): Promise<void> {
  const { result, shadowedBy } = outcome
  pathIssues.value = outcome.issues
  if (result === null) return
  const other = shadowedBy
    ? t('settings.toolBuilds.notice.other', {
        path: shadowedBy.path,
        origin: originText(shadowedBy, t),
      })
    : null
  const decided = system.info?.tools.ffmpeg.build_id !== result.id
  const notUsed = use && decided ? (result.not_used ?? other) : null
  const { version } = result
  showSwitch(result.id, result.switch ?? null, { version, used: use && !decided, notUsed, jobs })
}

async function installBuild(build: AvailableToolBuild, use: boolean, at: Place): Promise<void> {
  if (installDisabled.value) return
  const from = document.activeElement
  clear()
  installing.value = { id: build.id, at }
  const jobs = activeJobs.value.length > 0
  try {
    const outcome = await install({ id: build.id }, { use, showsFailure: true })
    if (outcome.done) await showInstall(outcome, use, jobs)
    else failed.value = { build, at, outcome }
  } finally {
    installing.value = null
  }
  await focusNotice(from)
}

async function fileInstalled(outcome: InstallOutcome): Promise<void> {
  await showInstall(outcome, true, activeJobs.value.length > 0)
  const active = document.activeElement
  await focusNotice(active?.closest('[data-component="install-file"]') ? active : null)
}

async function useBuild(id: string): Promise<void> {
  if (useDisabled.value) return
  const from = document.activeElement
  clear()
  busyId.value = id
  const jobs = activeJobs.value.length > 0
  try {
    const { done, result, failure } = await switchTo(id)
    if (failure !== null) {
      refusal.value = { id, why: failure }
      await load()
    } else if (done) {
      const version = installed.value.find((build) => build.id === id)?.version
      showSwitch(id, result, { version, jobs })
    }
  } finally {
    busyId.value = null
  }
  await focusNotice(from)
}

/** A path of Settings decides: removes it, then uses the build that the user asked for. */
async function applyFix(id: string, fix: Fix): Promise<void> {
  if (useDisabled.value) return
  busyId.value = id
  try {
    await settings.update(fix.patch)
    await system.rescanTools()
  } catch (error) {
    // The API client has shown it as a toast.
    if (!(error instanceof ApiError)) throw error
    return
  } finally {
    busyId.value = null
  }
  await useBuild(id)
}

async function closeNotice(): Promise<void> {
  system.buildNotice = null
  await nextTick()
  if (focusLost()) heading.value?.focus()
}

async function removeBuild(id: string): Promise<void> {
  refusal.value = null
  removing.value = true
  const why = await remove(id)
  removing.value = false
  if (why === null) {
    await installedList.value?.refocus()
    return
  }
  refusal.value = { id, why }
  await load()
}
</script>

<template>
  <div class="build-manager" data-component="build-manager">
    <section class="build-manager__part" :aria-label="t('settings.toolBuilds.installedTitle')">
      <h3 ref="heading" class="build-manager__title" tabindex="-1">
        {{ t('settings.toolBuilds.installedTitle') }}
      </h3>
      <p v-if="override" class="build-manager__muted" data-field="override-note">{{ override }}</p>
      <BuildNotice
        v-if="notice"
        ref="noticeBox"
        :key="notice.shown.id"
        :notice="notice.shown"
        :name="notice.name"
        :previous="notice.previous"
        :disabled="useDisabled"
        @switch-back="useBuild"
        @close="closeNotice"
      />
      <RefusalList :issues="issues" data-field="build-failure" />
      <DownloadOffline
        v-if="failedHere?.outcome.offline"
        :build="{
          name: t('settings.toolBuilds.name', { version: failedHere.build.releaseVersion }),
          archiveUrl: failedHere.build.archiveUrl,
          sha256: failedHere.build.sha256,
        }"
      />
      <p v-if="system.installedBuilds === null" class="build-manager__muted" role="status">
        {{ loadFailed ? t('settings.toolBuilds.loadFailed') : t('settings.toolBuilds.loading') }}
      </p>
      <p
        v-else-if="installed.length === 0"
        class="build-manager__muted"
        data-field="none-installed"
      >
        {{ t('settings.toolBuilds.none') }}
      </p>
      <!-- With the last build removed, the list stays: its dialog may still be closing. -->
      <InstalledBuilds
        v-if="system.installedBuilds !== null"
        ref="installedList"
        :builds="installed"
        :names="names"
        :refusal="refusal"
        :busy-id="busyId"
        :use-disabled="useDisabled"
        :remove-disabled="removing || switching || busyId !== null"
        :install-disabled="installDisabled || locked"
        @use="useBuild"
        @remove="removeBuild"
        @update="(offer) => installBuild(fromOffer(offer), true, 'installed')"
        @fix="applyFix"
        @emptied="heading?.focus()"
      />
      <ToolTaskProgress
        v-if="switching"
        :task="switchTask"
        :label="t('settings.toolBuilds.switching')"
      />
      <ToolTaskProgress
        v-if="fetching && !inList(installing?.at)"
        :task="fetchTask"
        :label="t('settings.tools.downloading')"
      />
      <InstallFile
        :disabled="installDisabled || locked"
        @start="clear"
        @installed="fileInstalled"
      />
    </section>
    <AvailableBuilds
      v-model:open="availableOpen"
      :installed="installed"
      :installing="installing?.id ?? null"
      :task="fetchTask"
      :failed="
        failed && inList(failed.at) ? { id: failed.build.id, outcome: failed.outcome } : null
      "
      :disabled="installDisabled"
      :locked="locked"
      @install="(build, use) => installBuild(build, use, 'available')"
    />
  </div>
</template>

<style scoped>
.build-manager,
.build-manager__part {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--rf-space-3);
}

.build-manager {
  gap: var(--rf-space-4);
}

.build-manager__title {
  margin: 0;
  font-size: var(--rf-text-subheading);
  font-weight: var(--rf-font-weight-bold);
  line-height: var(--rf-line-height-tight);
}

.build-manager__muted {
  margin: 0;
  color: var(--rf-color-text-muted);
  overflow-wrap: anywhere;
}
</style>
