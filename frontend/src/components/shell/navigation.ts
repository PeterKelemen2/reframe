import { Activity, Columns3, ListVideo, Settings, SlidersHorizontal } from '@lucide/vue'
import { type Component, computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import { platform } from '@/platform'
import { usePushStore } from '@/stores/push'
import { useSystemStore } from '@/stores/system'
import { useToastStore } from '@/stores/toasts'

export interface NavItem {
  to: string
  /** The route's name. */
  name: 'workspace' | 'queue' | 'presets' | 'activity' | 'settings'
  label: string
  icon: Component
}

/** *Switch server*, which only the Android app has. */
export function useSwitchServer() {
  const { t } = useI18n()
  const toasts = useToastStore()
  const canSwitchServer = computed(() => platform.app?.has('servers') === true)

  async function switchServer(): Promise<void> {
    if ((await platform.app?.switchServer()) === false) {
      toasts.push({ severity: 'error', summary: t('shell.nav.switchServerFailed'), life: 10_000 })
    }
  }

  return { canSwitchServer, switchServer }
}

/** What the rail and the phone's bar offer: the views, and signing out where there is a password. */
export function useNavigation() {
  const { t } = useI18n()
  const system = useSystemStore()

  const items = computed<NavItem[]>(() => [
    { to: '/', name: 'workspace', label: t('app.views.workspace'), icon: Columns3 },
    { to: '/queue', name: 'queue', label: t('app.views.queue'), icon: ListVideo },
    { to: '/presets', name: 'presets', label: t('app.views.presets'), icon: SlidersHorizontal },
    { to: '/activity', name: 'activity', label: t('app.views.activity'), icon: Activity },
  ])
  const settings = computed<NavItem>(() => ({
    to: '/settings',
    name: 'settings',
    label: t('app.views.settings'),
    icon: Settings,
  }))
  const canLogout = computed(() => system.auth?.mode === 'password')
  const push = usePushStore()
  const loggingOut = computed(() => push.leaving)

  async function logout(): Promise<void> {
    if (push.leaving) return
    try {
      // While the login still allows it: in the app, this phone stops getting notifications.
      await push.leave()
      await system.logout()
    } catch (error) {
      // The API client has shown the problem as a toast.
      if (!(error instanceof ApiError)) throw error
    }
  }

  return { items, settings, canLogout, loggingOut, logout }
}
