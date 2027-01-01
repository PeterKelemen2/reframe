<script setup lang="ts">
import { LoaderCircle, Trash2 } from '@lucide/vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { computed, nextTick, ref, shallowRef, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Fix, Schemas } from '@/api/types'
import type { StatusTone } from '@/components/base/types'
import { focusLost } from '@/components/shell/focus'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { formatBytes } from '@/components/summary/format'
import { useSystemStore } from '@/stores/system'

import BuildStatus from './BuildStatus.vue'
import RefusalList from './RefusalList.vue'
import { formatDay, parseBuildVersion } from './toolBuilds'
import type { BuildFailure } from './useBundledTools'

type InstalledToolBuild = Schemas['InstalledToolBuild']
type ToolBuildOffer = Schemas['ToolBuildOffer']

/** The installed FFmpeg builds, each with what it is, *Use* and *Remove*. */
const props = defineProps<{
  builds: InstalledToolBuild[]
  names: Map<string, string>
  /** Why the last switch or removal of a build was refused. */
  refusal: { id: string; why: BuildFailure } | null
  /** The build that is being switched to or removed. */
  busyId: string | null
  /** The settings are read-only, or a switch runs. */
  useDisabled: boolean
  removeDisabled: boolean
  /** An install or a switch runs. */
  installDisabled: boolean
}>()
const emit = defineEmits<{
  use: [id: string]
  remove: [id: string]
  /** Install the version that this release has for the outdated build. */
  update: [offer: ToolBuildOffer]
  fix: [id: string, fix: Fix]
  /** The last build has gone, with the focus on it. */
  emptied: []
}>()

const { t, n, locale } = useI18n()
const system = useSystemStore()
const list = useTemplateRef<HTMLUListElement>('list')

interface Row {
  build: InstalledToolBuild
  name: string
  status: { tone: StatusTone; label: string } | null
  facts: string
  canUse: boolean
  canRemove: boolean
  update: ToolBuildOffer | null
}

/** The new version of an outdated build, unless it is installed already. */
function updateOf(build: InstalledToolBuild): ToolBuildOffer | null {
  if (!build.outdated) return null
  const offer = system.builds?.builds?.find((found) => found.name === build.name)
  if (offer === undefined || typeof offer.size !== 'number') return null
  return props.builds.some((other) => other.id === offer.version) ? null : offer
}

function trustText(build: InstalledToolBuild): string {
  switch (build.trust) {
    case 'pinned': {
      const label = build.label ?? t('settings.toolBuilds.trust.pinned')
      return build.outdated ? t('settings.toolBuilds.trust.outdated', { label }) : label
    }
    case 'release':
      return t('settings.toolBuilds.trust.release')
    case 'unknown':
      return t('settings.toolBuilds.trust.file')
  }
}

/** With a path for ffmpeg alone, Reframe can take only the ffprobe of a build. */
function onlyFfprobe(build: InstalledToolBuild): boolean {
  const tools = system.info?.tools
  return build.in_use && tools?.ffprobe.build_id === build.id && tools.ffmpeg.build_id !== build.id
}

function statusOf(build: InstalledToolBuild): Row['status'] {
  if (build.problem) return { tone: 'error', label: t('settings.toolBuilds.damaged') }
  if (onlyFfprobe(build)) return { tone: 'warn', label: t('settings.toolBuilds.onlyFfprobe') }
  if (build.in_use) return { tone: 'ok', label: t('settings.toolBuilds.inUse') }
  if (build.selected) return { tone: 'warn', label: t('settings.toolBuilds.chosenNotUsed') }
  return null
}

function factsOf(build: InstalledToolBuild): string {
  const date = parseBuildVersion(build.version)?.date
  const size = formatBytes(build.size, t, n)
  const trust = trustText(build)
  return date === undefined
    ? t('settings.toolBuilds.factsNoDate', { trust, size })
    : t('settings.toolBuilds.facts', { trust, size, date: formatDay(date, locale.value) })
}

const rows = computed<Row[]>(() =>
  props.builds.map((build) => ({
    build,
    name: props.names.get(build.id) ?? build.id,
    status: statusOf(build),
    facts: factsOf(build),
    canUse: !build.problem && (!build.in_use || onlyFfprobe(build)),
    canRemove: !build.in_use && !build.selected && build.used_by_jobs.length === 0,
    update: updateOf(build),
  })),
)

const asked = shallowRef<Row | null>(null)
const asking = ref(false)
/** Where the removed build was in the list: the focus goes to the one that takes its place. */
let removedAt: number | null = null

function ask(row: Row): void {
  asked.value = row
  asking.value = true
}

function agree(): void {
  asking.value = false
  if (asked.value === null) return
  removedAt = rows.value.findIndex((row) => row.build.id === asked.value?.build.id)
  emit('remove', asked.value.build.id)
}

/** The dialog gives the focus back to *Remove*, which goes away before or after that. */
async function refocus(): Promise<void> {
  await nextTick()
  if (removedAt === null || !focusLost()) return
  const items = list.value?.querySelectorAll<HTMLElement>('[data-build-id]') ?? []
  const next = items[Math.min(removedAt, items.length - 1)]
  removedAt = null
  if (next === undefined) emit('emptied')
  else next.focus()
}

defineExpose({ refocus })
</script>

<template>
  <ul
    v-if="rows.length > 0"
    ref="list"
    class="installed-builds"
    :aria-label="t('settings.toolBuilds.installedTitle')"
  >
    <li
      v-for="row in rows"
      :key="row.build.id"
      class="installed-builds__row"
      tabindex="-1"
      :data-build-id="row.build.id"
      :data-in-use="row.build.in_use"
    >
      <div class="installed-builds__body">
        <h4 class="installed-builds__name">
          {{ t('settings.toolBuilds.name', { version: row.name }) }}
        </h4>
        <div class="installed-builds__about">
          <p class="installed-builds__facts" data-field="facts">{{ row.facts }}</p>
          <code class="installed-builds__version" data-field="version">{{
            row.build.version
          }}</code>
        </div>
        <p v-if="row.build.problem" class="installed-builds__problem" data-field="problem">
          {{ t('settings.toolBuilds.damagedReason', { reason: row.build.problem }) }}
        </p>
        <p
          v-if="row.build.used_by_jobs.length > 0"
          class="installed-builds__facts"
          data-field="used-by-jobs"
        >
          {{ t('settings.toolBuilds.usedByJobs', row.build.used_by_jobs.length) }}
        </p>
        <div v-if="row.update" class="installed-builds__update" data-field="outdated">
          <span>{{ t('settings.tools.outdated', { name: row.build.name }) }}</span>
          <FocusSafeButton
            :label="t('settings.tools.downloadPinned', { label: row.update.label })"
            size="small"
            :disabled="installDisabled"
            data-action="download-pinned"
            @click="emit('update', row.update)"
          />
        </div>
        <template v-if="refusal?.id === row.build.id">
          <RefusalList :issues="refusal.why.issues" data-field="refusal" />
          <div
            v-if="refusal.why.issues.some((issue) => issue.fixes?.length)"
            class="installed-builds__fixes"
          >
            <FocusSafeButton
              v-for="fix in refusal.why.issues.flatMap((issue) => issue.fixes ?? [])"
              :key="fix.label"
              size="small"
              severity="secondary"
              outlined
              :label="fix.label"
              :disabled="useDisabled"
              data-action="fix"
              @click="emit('fix', row.build.id, fix)"
            />
          </div>
        </template>
      </div>
      <div class="installed-builds__actions">
        <BuildStatus v-if="row.status" :tone="row.status.tone" :label="row.status.label" />
        <FocusSafeButton
          v-if="row.canUse"
          class="installed-builds__use"
          :label="t('settings.toolBuilds.use')"
          :aria-label="t('settings.toolBuilds.useOf', { version: row.name })"
          :disabled="useDisabled"
          :aria-busy="busyId === row.build.id || undefined"
          data-action="use"
          @click="emit('use', row.build.id)"
        >
          <template v-if="busyId === row.build.id" #icon>
            <LoaderCircle class="installed-builds__spin" :size="16" aria-hidden="true" />
          </template>
        </FocusSafeButton>
        <FocusSafeButton
          v-if="row.canRemove"
          :label="t('settings.toolBuilds.remove')"
          :aria-label="t('settings.toolBuilds.removeOf', { version: row.name })"
          severity="secondary"
          outlined
          :disabled="removeDisabled"
          data-action="remove-build"
          @click="ask(row)"
        >
          <template #icon>
            <Trash2 :size="16" aria-hidden="true" />
          </template>
        </FocusSafeButton>
      </div>
    </li>
  </ul>
  <Dialog
    v-model:visible="asking"
    modal
    :header="t('settings.toolBuilds.removeTitle', { version: asked?.name ?? '' })"
    :style="{ width: 'min(28rem, calc(100vw - 2rem))' }"
    data-dialog="remove-build"
    @after-hide="refocus"
  >
    <div v-if="asked" class="installed-builds__ask">
      <p>
        {{ t('settings.toolBuilds.removeText', { size: formatBytes(asked.build.size, t, n) }) }}
      </p>
      <p>
        {{
          asked.build.trust === 'unknown'
            ? t('settings.toolBuilds.removeFile')
            : t('settings.toolBuilds.removeListed')
        }}
      </p>
    </div>
    <template #footer>
      <Button
        severity="secondary"
        text
        :label="t('settings.toolBuilds.cancel')"
        autofocus
        data-action="cancel-remove"
        @click="asking = false"
      />
      <Button
        severity="danger"
        :label="t('settings.toolBuilds.remove')"
        data-action="confirm-remove"
        @click="agree"
      />
    </template>
  </Dialog>
</template>

<style scoped>
.installed-builds {
  margin: 0;
  padding: 0;
  list-style: none;
}

.installed-builds__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-3) var(--rf-space-4);
  padding: var(--rf-space-3) var(--rf-space-4);
  border-bottom: 1px solid var(--rf-color-border);
  /* The rows reach the frame: a ring outside one would lie on its neighbours. */
  outline-offset: -2px;
}

.installed-builds__row[data-in-use='true'] {
  background: var(--p-highlight-background);
}

.installed-builds__body {
  display: flex;
  flex: 1 1 20rem;
  flex-direction: column;
  gap: var(--rf-space-1);
  min-width: 0;
  overflow-wrap: anywhere;
}

.installed-builds__name {
  margin: 0;
  font-size: inherit;
  font-weight: var(--rf-font-weight-bold);
}

.installed-builds__about {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--rf-space-4);
}

.installed-builds__facts,
.installed-builds__problem {
  margin: 0;
  font-size: var(--rf-font-size-sm);
}

.installed-builds__facts,
.installed-builds__version {
  color: var(--rf-color-text-muted);
}

.installed-builds__version {
  font-size: var(--rf-font-size-sm);
}

.installed-builds__problem {
  color: var(--p-status-error-color);
}

.installed-builds__update,
.installed-builds__fixes,
.installed-builds__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
}

.installed-builds__use {
  min-width: 6rem;
}

.installed-builds__ask {
  display: grid;
  gap: var(--rf-space-2);
}

.installed-builds__ask p {
  margin: 0;
}

.installed-builds__spin {
  animation: installed-builds-spin 1s linear infinite;
}

@keyframes installed-builds-spin {
  to {
    transform: rotate(360deg);
  }
}

:root[data-layout='phone'] .installed-builds__actions :deep(.p-button) {
  flex: 1;
}
</style>
