<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterView, useRoute, useRouter } from 'vue-router'

import { desktopBackend } from '@/api/boot'
import DefaultsDialog from '@/components/defaults/DefaultsDialog.vue'
import HelpPanel from '@/components/help/HelpPanel.vue'
import PowerBanner from '@/components/queue/PowerBanner.vue'
import BackendErrorScreen from '@/components/shell/BackendErrorScreen.vue'
import BootScreen from '@/components/shell/BootScreen.vue'
import LoginScreen from '@/components/shell/LoginScreen.vue'
import MenuEntryOffer from '@/components/shell/MenuEntryOffer.vue'
import NavBar from '@/components/shell/NavBar.vue'
import NavRail from '@/components/shell/NavRail.vue'
import PrivateQueueBanner from '@/components/shell/PrivateQueueBanner.vue'
import QuitDialog from '@/components/shell/QuitDialog.vue'
import ReconnectOverlay from '@/components/shell/ReconnectOverlay.vue'
import { refocusAfterNavigation } from '@/components/shell/focus'
import { useKeptViews } from '@/components/shell/keptViews'
import ShellToasts from '@/components/shell/ShellToasts.vue'
import FileBrowserDialog from '@/components/sources/FileBrowserDialog.vue'
import { useInPlaceReload } from '@/components/summary/useInPlaceReload'
import { useAndroidApp } from '@/composables/useAndroidApp'
import { useOpenPaths } from '@/composables/useOpenPaths'
import { type QuitAnswer, useQuitFlow } from '@/composables/useQuitFlow'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { useShortcuts } from '@/composables/useShortcuts'
import { useTheme } from '@/composables/useTheme'
import { useUnsavedEdits } from '@/composables/useUnsavedEdits'
import { platform } from '@/platform'
import { loadViews } from '@/router'
import { useQueueStore } from '@/stores/queue'
import { useSystemStore } from '@/stores/system'

/** In ms: the first view reads its data and draws first. */
const VIEWS_DELAY = 1500

const system = useSystemStore()
const queue = useQueueStore()
const route = useRoute()
const { n } = useI18n()
const phone = usePhoneLayout()

// Follows the theme and density saved in the server's settings.
useTheme()
useShortcuts()
useInPlaceReload()
useOpenPaths()
useAndroidApp()
useUnsavedEdits()
const router = useRouter()
// The first-run screen in the workspace is not kept: it counts as open for what it says.
const keptViews = useKeptViews(router, () => system.ffmpegProblem === null)
onUnmounted(refocusAfterNavigation(router))
const quit = useQuitFlow()

/** The desktop app's server restarts under a running app (before the first start: the boot screen). */
const reconnecting = computed(
  () => desktopBackend.value?.state === 'starting' && system.phase !== 'booting',
)
const privateQueue = computed(() =>
  desktopBackend.value?.state === 'ready' ? desktopBackend.value.info.privateQueue : null,
)
// `starting` carries no backend: what *Reconnecting…* says depends on the one that went away.
const lastOwned = ref(true)
watch(
  desktopBackend,
  (state) => {
    if (state?.state === 'ready') lastOwned.value = state.info.owned
  },
  { immediate: true },
)

async function retryBackend(): Promise<void> {
  await platform.desktop?.retryBackend()
}

// A failed request is a toast already; the app stays open.
function answerQuit(choice: QuitAnswer): void {
  quit.answer(choice).catch((error: unknown) => console.error('quit failed', error))
}

// Once the app has nothing else to do, so that the first visit to a view does not wait for its code.
watch(
  () => system.phase === 'ready',
  (ready, _before, onCleanup) => {
    if (!ready) return
    const timer = setTimeout(() => void loadViews(), VIEWS_DELAY)
    onCleanup(() => clearTimeout(timer))
  },
  { immediate: true },
)

watch(
  () => queue.overallProgress,
  (value) =>
    platform.setTaskbarProgress(
      value,
      value === null ? null : n(value, { style: 'percent', maximumFractionDigits: 0 }),
    ),
  { immediate: true },
)
</script>

<template>
  <BackendErrorScreen
    v-if="desktopBackend?.state === 'failed'"
    :error="desktopBackend.error"
    :retry="retryBackend"
  />
  <RouterView v-else-if="system.phase === 'ready' && route.meta.bare" />
  <div v-else-if="system.phase === 'ready'" class="app-shell">
    <NavRail v-if="!phone" />
    <div class="app-shell__main">
      <!-- Above every view: a when-done countdown must be seen and cancelled wherever the user is. -->
      <PowerBanner />
      <PrivateQueueBanner v-if="privateQueue" :queue="privateQueue" />
      <RouterView v-slot="{ Component }">
        <KeepAlive :include="keptViews">
          <component :is="Component" />
        </KeepAlive>
      </RouterView>
    </div>
    <NavBar v-if="phone" />
    <HelpPanel />
  </div>
  <LoginScreen v-else-if="system.phase === 'login'" />
  <BootScreen v-else :offline="system.phase === 'offline'" />
  <ReconnectOverlay v-if="reconnecting" :owned="lastOwned" />
  <ShellToasts />
  <!-- The server's file browser: the desktop app has the system's dialogs. -->
  <FileBrowserDialog v-if="platform.kind === 'web'" />
  <QuitDialog :question="quit.question.value" @answer="answerQuit" />
  <DefaultsDialog v-if="system.phase === 'ready'" />
  <MenuEntryOffer
    v-if="system.phase === 'ready' && platform.desktop !== null"
    :shell="platform.desktop"
  />
</template>

<style scoped>
.app-shell {
  display: flex;
  min-height: 100dvh;
}

.app-shell__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  height: 100dvh;
  padding: var(--rf-safe-top) var(--rf-safe-right) var(--rf-safe-bottom) 0;
}

:root[data-layout='phone'] .app-shell {
  flex-direction: column;
  height: 100dvh;
  min-height: 0;
}

:root[data-layout='phone'] .app-shell__main {
  height: auto;
  min-height: 0;
  padding-bottom: 0;
  padding-left: var(--rf-safe-left);
}

/* Each view fills what the banner leaves; a view's own height would push the page past the window. */
.app-shell__main > :deep(main) {
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  height: auto;
}
</style>
