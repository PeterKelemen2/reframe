<script setup lang="ts">
import { ChevronRight, LoaderCircle, RefreshCw, TriangleAlert } from '@lucide/vue'
import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'

import { ApiError } from '@/api/client'
import type { Schemas, TaskInfo } from '@/api/types'
import Fold from '@/components/base/Fold.vue'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { useSystemStore } from '@/stores/system'

import AvailableBuild from './AvailableBuild.vue'
import {
  AVAILABLE_HASH,
  type AvailableToolBuild,
  buildNames,
  fromOffer,
  fromRelease,
} from './toolBuilds'
import type { InstallOutcome } from './useBundledTools'

/** The builds that can be installed, closed at first: only opening it asks GitHub for the list. */
const props = defineProps<{
  installed: readonly Schemas['InstalledToolBuild'][]
  /** The build that this front end installs now. */
  installing: string | null
  task: TaskInfo | null
  failed: { id: string; outcome: InstallOutcome } | null
  disabled: boolean
  locked: boolean
}>()
const emit = defineEmits<{ install: [build: AvailableToolBuild, use: boolean] }>()

const { t, locale } = useI18n()
const system = useSystemStore()
const route = useRoute()
const router = useRouter()
const id = useId()
const toggle = useTemplateRef<HTMLButtonElement>('toggle')

/** Reading the list is what asks GitHub, so nothing else opens it. */
const open = defineModel<boolean>('open', { default: false })
const olderOpen = ref(false)
const reading = ref(false)

const offers = computed(() => (system.builds?.builds ?? []).map(fromOffer))
const newest = computed(() => (system.releases?.newest ?? []).map(fromRelease))
const older = computed(() => (system.releases?.older ?? []).map(fromRelease))
const names = computed(() =>
  buildNames([...offers.value, ...newest.value, ...older.value], locale.value),
)
const problem = computed(() => system.releases?.problem ?? null)
const readAt = computed(() => {
  const at = system.releases?.fetched_at
  if (!at) return null
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(at),
  )
})

function stateOf(build: AvailableToolBuild): 'available' | 'installed' | 'used' {
  const found = props.installed.find((other) => other.id === build.id)
  // A damaged one can be installed again.
  if (found === undefined || found.problem) return 'available'
  return found.in_use ? 'used' : 'installed'
}

async function read(refresh = false): Promise<void> {
  if (reading.value) return
  reading.value = true
  try {
    await system.loadReleases(refresh)
  } catch (error) {
    // The API client has shown it as a toast.
    if (!(error instanceof ApiError)) throw error
  } finally {
    reading.value = false
  }
}

async function setOpen(next: boolean): Promise<void> {
  if (next === open.value) return
  open.value = next
  if (next) await read()
}

watch(
  () => route.hash,
  async (hash) => {
    if (hash !== AVAILABLE_HASH) return
    void setOpen(true)
    await nextTick()
    toggle.value?.focus()
    toggle.value?.scrollIntoView({ block: 'start' })
    // Else a reload or a restored tab opens the list again, and asks GitHub without a click.
    await router.replace({ hash: '' })
  },
  { immediate: true, flush: 'post' },
)

function bind(build: AvailableToolBuild) {
  return {
    build,
    name: names.value.get(build.id) ?? build.id,
    state: stateOf(build),
    installing: props.installing === build.id,
    task: props.task,
    failed: props.failed?.id === build.id ? props.failed.outcome : null,
    disabled: props.disabled,
    locked: props.locked,
    onInstall: (use: boolean) => emit('install', build, use),
  }
}
</script>

<template>
  <section
    class="available-builds"
    :aria-labelledby="`${id}-title`"
    data-component="available-builds"
  >
    <h3 :id="`${id}-title`" class="available-builds__title">
      <button
        ref="toggle"
        type="button"
        class="available-builds__toggle"
        :aria-expanded="open"
        :aria-controls="`${id}-body`"
        data-action="toggle-available"
        @click="setOpen(!open)"
      >
        <ChevronRight
          class="available-builds__chevron"
          :class="{ 'available-builds__chevron--open': open }"
          :size="18"
          aria-hidden="true"
        />
        <span>{{ t('settings.toolBuilds.availableTitle') }}</span>
      </button>
    </h3>
    <Fold>
      <div v-if="open" :id="`${id}-body`" class="available-builds__body">
        <div>
          <h4 class="available-builds__group">{{ t('settings.toolBuilds.testedTitle') }}</h4>
          <p v-if="offers.length === 0" class="available-builds__muted" data-field="no-offers">
            {{ system.builds === null ? t('settings.builds.loading') : t('settings.builds.none') }}
          </p>
          <ul v-else class="available-builds__list" data-group="offers">
            <AvailableBuild v-for="build in offers" :key="build.id" v-bind="bind(build)" />
          </ul>
        </div>

        <div class="available-builds__releases">
          <div class="available-builds__head">
            <h4 class="available-builds__group">{{ t('settings.toolBuilds.releasesTitle') }}</h4>
            <FocusSafeButton
              class="available-builds__refresh"
              :label="t('settings.toolBuilds.refresh')"
              :aria-label="t('settings.toolBuilds.refreshList')"
              severity="secondary"
              outlined
              size="small"
              :disabled="reading"
              data-action="refresh-releases"
              @click="read(true)"
            >
              <template #icon>
                <LoaderCircle
                  v-if="reading"
                  class="available-builds__spin"
                  :size="16"
                  aria-hidden="true"
                />
                <RefreshCw v-else :size="16" aria-hidden="true" />
              </template>
            </FocusSafeButton>
          </div>
          <p class="available-builds__muted">{{ t('settings.toolBuilds.notTested') }}</p>
          <p class="available-builds__muted" role="status" data-field="list-date">
            <template v-if="reading">{{ t('settings.toolBuilds.reading') }}</template>
            <template v-else-if="readAt && !problem">{{
              t('settings.toolBuilds.readAt', { time: readAt })
            }}</template>
          </p>
          <div
            v-if="problem && !reading"
            class="available-builds__problem"
            role="alert"
            data-field="list-problem"
            :data-code="problem.code"
          >
            <TriangleAlert class="available-builds__problem-icon" :size="18" aria-hidden="true" />
            <div>
              <p>
                {{
                  readAt
                    ? t('settings.toolBuilds.oldList', { time: readAt })
                    : t('settings.toolBuilds.noList')
                }}
              </p>
              <p>{{ problem.message }}</p>
            </div>
          </div>
          <p
            v-else-if="readAt && newest.length + older.length === 0"
            class="available-builds__muted"
            data-field="empty-list"
          >
            {{ t('settings.toolBuilds.emptyList') }}
          </p>

          <ul v-if="newest.length > 0" class="available-builds__list" data-group="newest">
            <AvailableBuild v-for="build in newest" :key="build.id" v-bind="bind(build)" />
          </ul>
          <details
            v-if="older.length > 0"
            data-group="older"
            @toggle="olderOpen = ($event.target as HTMLDetailsElement).open"
          >
            <summary data-action="toggle-older">
              {{ t('settings.toolBuilds.older', { count: older.length }) }}
            </summary>
            <ul v-if="olderOpen" class="available-builds__list">
              <AvailableBuild v-for="build in older" :key="build.id" v-bind="bind(build)" />
            </ul>
          </details>
        </div>
      </div>
    </Fold>
  </section>
</template>

<style scoped>
.available-builds {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--rf-space-3);
}

.available-builds__title {
  margin: 0;
  font-size: var(--rf-text-subheading);
  font-weight: var(--rf-font-weight-bold);
  line-height: var(--rf-line-height-tight);
}

.available-builds__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--rf-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  text-align: start;
  cursor: pointer;
  scroll-margin-top: var(--rf-space-4);
}

.available-builds__chevron {
  flex: none;
  transition: transform var(--rf-duration) ease;
}

.available-builds__chevron--open {
  transform: rotate(90deg);
}

.available-builds__body,
.available-builds__releases {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--rf-space-2);
}

.available-builds__body {
  gap: var(--rf-space-4);
}

.available-builds__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--rf-space-2);
}

.available-builds__group {
  margin: 0;
  font-size: inherit;
  font-weight: var(--rf-font-weight-bold);
}

.available-builds__muted {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.available-builds__muted:empty {
  display: none;
}

.available-builds__problem {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--rf-space-2);
  padding: var(--rf-space-2) var(--rf-space-3);
  border: 1px solid var(--p-status-warn-border-color);
  border-radius: var(--rf-radius-md);
  background: var(--p-status-warn-background);
  overflow-wrap: anywhere;
}

.available-builds__problem p {
  margin: 0;
}

.available-builds__problem p::first-letter {
  text-transform: uppercase;
}

.available-builds__problem-icon {
  margin-top: 0.1em;
  color: var(--p-status-warn-color);
}

/* A block, not one more nested grid: in WebKit the layout can then take minutes. */
.available-builds__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.available-builds__spin {
  animation: available-builds-spin 1s linear infinite;
}

@keyframes available-builds-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
