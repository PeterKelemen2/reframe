<script setup lang="ts">
import { FileArchive, LoaderCircle } from '@lucide/vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Schemas, ValidationIssue } from '@/api/types'
import KeyValue from '@/components/base/KeyValue.vue'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { formatBytes } from '@/components/summary/format'
import { platform } from '@/platform'
import { useSystemStore } from '@/stores/system'

import RefusalList from './RefusalList.vue'
import {
  type BuildFailure,
  errorIssue,
  type InstallOutcome,
  useBundledTools,
} from './useBundledTools'

/**
 * *Install from file*: any FFmpeg archive. Reframe tells by its SHA-256 which build it is; for an
 * unknown one the desktop app asks, and the web app says what to do on the server.
 */
// `onInstalled` is a prop, not an event: an install can end after this component has gone, and
// an unmounted component's events are dropped.
const props = defineProps<{
  disabled?: boolean
  onInstalled?: (outcome: InstallOutcome) => void
}>()
const emit = defineEmits<{ start: [] }>()

const FILTERS = ['.xz', '.gz', '.bz2', '.zst', '.zip', '.7z']
// Word by word, so that a narrow screen does not break an option at its hyphens.
const COMMAND = 'reframe tools install --file ARCHIVE --allow-unknown'.split(' ')
const VARIABLES = ['REFRAME_FFMPEG', 'REFRAME_FFPROBE'] as const

const { t, n } = useI18n()
const system = useSystemStore()
const { fetching, install } = useBundledTools()

system.fileViews += 1
onUnmounted(() => (system.fileViews -= 1))

const desktop = computed(() => system.info?.mode === 'desktop')
const running = ref(false)
const busy = computed(() => props.disabled || fetching.value || running.value)
const failure = computed(() => (system.buildProblem?.kind === 'file' ? system.buildProblem : null))
/** The archive that the dialog asks about. It stays while the dialog fades out. */
const asked = shallowRef(system.buildQuestion)
watch(
  () => system.buildQuestion,
  (question) => {
    if (question !== null) asked.value = question
  },
)
const asking = computed({
  get: () => system.buildQuestion !== null,
  set: (open) => {
    if (!open) system.buildQuestion = null
  },
})

const unknownOnServer = computed(
  () => !desktop.value && failure.value?.why.code === 'tools.archive_unknown',
)
const issues = computed<ValidationIssue[]>(() => {
  if (failure.value === null || unknownOnServer.value) return []
  const { file, why } = failure.value
  return [errorIssue(t('settings.toolBuilds.failed', { reason: reasonOf(file, why) }), why.code)]
})

/** The server's words name the paths in Settings, which a browser cannot set. */
function reasonOf(file: string, why: BuildFailure): string {
  if (!desktop.value && why.code === 'tools.archive_7z') {
    return t('settings.toolBuilds.file.sevenZip', { file })
  }
  if (!desktop.value && why.code === 'tools.archive_ambiguous') {
    return t('settings.toolBuilds.file.ambiguous', { file })
  }
  return why.message
}

function fileName(path: string): string {
  return path.split(/[\\/]/).at(-1) ?? path
}

async function run(path: string, sha256?: string): Promise<void> {
  running.value = true
  system.clearBuildResults()
  emit('start')
  try {
    const source = sha256 === undefined ? { path } : { path, sha256 }
    const outcome = await install(source, { showsFailure: true })
    if (outcome.done) {
      props.onInstalled?.(outcome)
      return
    }
    const why = outcome.failure
    if (why === null) return
    if (desktop.value && why.code === 'tools.archive_unknown') {
      system.askAboutArchive({ path, archive: why.data as Schemas['UnknownArchive'] })
    } else {
      system.keepBuildProblem({ kind: 'file', file: fileName(path), why })
    }
  } finally {
    running.value = false
  }
}

async function choose(): Promise<void> {
  if (busy.value) return
  const [path] = await platform.pickFiles({ multiple: false, filters: FILTERS })
  if (path !== undefined) await run(path)
}

async function agree(): Promise<void> {
  const question = system.buildQuestion
  asking.value = false
  if (question !== null) await run(question.path, question.archive.sha256)
}
</script>

<template>
  <div class="install-file" data-component="install-file">
    <FocusSafeButton
      class="install-file__button"
      :label="t('settings.builds.installFile')"
      severity="secondary"
      outlined
      :disabled="busy"
      data-action="install-file"
      @click="choose"
    >
      <template #icon>
        <LoaderCircle v-if="running" class="install-file__spin" :size="18" aria-hidden="true" />
        <FileArchive v-else :size="18" aria-hidden="true" />
      </template>
    </FocusSafeButton>
    <RefusalList :issues data-field="file-failure" />
    <div
      v-if="unknownOnServer && failure"
      class="install-file__unknown"
      role="alert"
      data-field="unknown-archive"
    >
      <p>{{ t('settings.toolBuilds.file.webUnknown', { file: failure.file }) }}</p>
      <ul>
        <li>
          <i18n-t keypath="settings.toolBuilds.file.webCommand">
            <template #command>
              <code
                ><template v-for="(word, at) in COMMAND" :key="word"
                  >{{ at ? ' ' : '' }}<span class="install-file__word">{{ word }}</span></template
                ></code
              >
            </template>
          </i18n-t>
        </li>
        <li>
          <i18n-t keypath="settings.toolBuilds.file.webVariables">
            <template #ffmpeg>
              <code>{{ VARIABLES[0] }}</code>
            </template>
            <template #ffprobe>
              <code>{{ VARIABLES[1] }}</code>
            </template>
          </i18n-t>
        </li>
      </ul>
      <p>{{ t('settings.toolBuilds.file.fromList') }}</p>
    </div>
    <Dialog
      v-model:visible="asking"
      modal
      :header="t('settings.toolBuilds.file.askTitle')"
      :style="{ width: 'min(36rem, calc(100vw - 2rem))' }"
      data-dialog="unknown-archive"
    >
      <div v-if="asked" class="install-file__ask">
        <p>{{ t('settings.toolBuilds.file.askIntro') }}</p>
        <dl class="rf-kv-list">
          <KeyValue :label="t('settings.toolBuilds.file.name')">
            <span class="install-file__value" data-field="archive-name">{{
              asked.archive.file_name
            }}</span>
          </KeyValue>
          <KeyValue :label="t('settings.toolBuilds.file.size')">
            <span data-field="archive-size">{{ formatBytes(asked.archive.size, t, n) }}</span>
          </KeyValue>
          <KeyValue :label="t('settings.builds.sha256')">
            <code class="install-file__value" data-field="archive-sha256">{{
              asked.archive.sha256
            }}</code>
          </KeyValue>
        </dl>
        <p data-field="not-checked">{{ t('settings.toolBuilds.file.askNotChecked') }}</p>
        <p>{{ t('settings.toolBuilds.file.fromList') }}</p>
      </div>
      <template #footer>
        <Button
          severity="secondary"
          text
          :label="t('settings.toolBuilds.cancel')"
          autofocus
          data-action="cancel-unknown"
          @click="asking = false"
        />
        <Button
          :label="t('settings.toolBuilds.file.install')"
          data-action="install-unknown"
          @click="agree"
        />
      </template>
    </Dialog>
  </div>
</template>

<style scoped>
.install-file {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-items: start;
  gap: var(--rf-space-2);
}

.install-file__unknown {
  display: grid;
  gap: var(--rf-space-2);
  padding: var(--rf-space-2) var(--rf-space-3);
  border: 1px solid var(--p-status-warn-border-color);
  border-radius: var(--rf-radius-md);
  background: var(--p-status-warn-background);
  overflow-wrap: anywhere;
}

.install-file__unknown p,
.install-file__ask p {
  margin: 0;
}

.install-file__unknown ul {
  display: grid;
  gap: var(--rf-space-1);
  margin: 0;
  padding-inline-start: var(--rf-space-4);
}

.install-file__ask {
  display: grid;
  gap: var(--rf-space-3);
}

.install-file__value {
  overflow-wrap: anywhere;
}

.install-file__word {
  white-space: nowrap;
}

.install-file__spin {
  animation: install-file-spin 1s linear infinite;
}

@keyframes install-file-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
