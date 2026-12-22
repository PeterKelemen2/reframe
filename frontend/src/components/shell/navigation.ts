import { Activity, Columns3, ListVideo, Settings, SlidersHorizontal } from '@lucide/vue'
import { type Component, computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError } from '@/api/client'
import { useSystemStore } from '@/stores/system'

export interface NavItem {
  to: string
  /** The route's name. */
  name: 'workspace' | 'queue' | 'presets' | 'activity' | 'settings'
  label: string
  icon: Component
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

  async function logout(): Promise<void> {
    try {
      await system.logout()
    } catch (error) {
      // The API client has shown the problem as a toast.
      if (!(error instanceof ApiError)) throw error
    }
  }

  return { items, settings, canLogout, logout }
}
