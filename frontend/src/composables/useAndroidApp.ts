/** What the page does for the Android app that shows it; nothing without one. */
import { onScopeDispose, watch } from 'vue'
import { useRouter } from 'vue-router'

import { closeTopOverlay, watchOverlays } from '@/components/base/backButton'
import { platform } from '@/platform'
import { usePushStore } from '@/stores/push'
import { useSystemStore } from '@/stores/system'

import { useTheme } from './useTheme'

/** The paths that the app may ask for; anything else is left alone. */
const OPENABLE = new Set(['/', '/queue', '/presets', '/activity', '/settings'])

export function useAndroidApp(): void {
  const app = platform.app
  if (app === null) return
  const router = useRouter()
  const system = useSystemStore()
  const push = usePushStore()
  const { dark } = useTheme()

  watch([dark, () => app.has('theme')], () => app.setDark(dark.value), { immediate: true })
  // At each start of the page once signed in, also when the app's answer comes after that.
  watch(
    () => system.phase === 'ready' && app.has('push'),
    (ready) => ready && void push.check(),
    { immediate: true },
  )

  const stops = [
    app.onBack(closeTopOverlay),
    watchOverlays((open) => app.setOverlayOpen(open)),
    app.onOpen((path) => {
      if (OPENABLE.has(path)) void router.push(path)
    }),
    app.onPushChanged(() => {
      if (system.phase === 'ready') void push.check()
    }),
  ]
  onScopeDispose(() => stops.forEach((stop) => stop()))
}
