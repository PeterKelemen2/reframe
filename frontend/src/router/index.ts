import { createRouter, createWebHistory, type RouteRecordRaw, type RouterHistory } from 'vue-router'

import WorkspaceView from '@/views/WorkspaceView.vue'

const VIEWS = {
  queue: () => import('@/views/QueueView.vue'),
  presets: () => import('@/views/PresetsView.vue'),
  activity: () => import('@/views/ActivityView.vue'),
  settings: () => import('@/views/SettingsView.vue'),
}

/** Fetches the code of every view. A view whose code does not come is fetched when it opens. */
export async function loadViews(): Promise<void> {
  await Promise.allSettled(Object.values(VIEWS).map((load) => load()))
}

/** The component sandbox of the design system; the production build leaves it out. */
const devRoutes: RouteRecordRaw[] = import.meta.env.DEV
  ? [{ path: '/sandbox', name: 'sandbox', component: () => import('@/views/SandboxView.vue') }]
  : []

/** The desktop app's detached preview window: the view alone, without the app shell. */
function desktopRoutes(): RouteRecordRaw[] {
  if (import.meta.env.VITE_PLATFORM !== 'desktop') return []
  return [
    {
      path: '/preview/:sourceId',
      name: 'preview-window',
      component: () => import('@/views/PreviewWindowView.vue'),
      meta: { bare: true },
    },
  ]
}

export function createAppRouter(history: RouterHistory = createWebHistory()) {
  return createRouter({
    history,
    routes: [
      { path: '/', name: 'workspace', component: WorkspaceView },
      { path: '/queue', name: 'queue', component: VIEWS.queue },
      { path: '/presets', name: 'presets', component: VIEWS.presets },
      { path: '/activity', name: 'activity', component: VIEWS.activity },
      { path: '/settings', name: 'settings', component: VIEWS.settings },
      ...desktopRoutes(),
      ...devRoutes,
      { path: '/:pathMatch(.*)*', redirect: '/' },
    ],
  })
}
