import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, type Pinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import Tooltip from 'primevue/tooltip'
import type { Component } from 'vue'
import { createMemoryHistory, type Router } from 'vue-router'

import { createAppI18n } from '@/i18n'
import { createAppRouter } from '@/router'

// jsdom has none; PrimeVue's popover and scrollable tabs watch sizes with one.
globalThis.ResizeObserver ??= class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

/**
 * Mounts a shell component with the app's i18n, router (memory history), a fresh Pinia and
 * PrimeVue without its CSS (tests only). `setup` runs with the Pinia active, before the mount.
 */
export async function mountShell<C extends Component>(
  component: C,
  options: {
    path?: string
    pinia?: Pinia
    props?: Record<string, unknown>
    setup?: () => void
  } = {},
) {
  const pinia = options.pinia ?? createPinia()
  setActivePinia(pinia)
  options.setup?.()
  const i18n = createAppI18n()
  const router: Router = createAppRouter(createMemoryHistory())
  await router.push(options.path ?? '/')
  await router.isReady()
  const wrapper = mount(component, {
    props: options.props,
    attachTo: document.body,
    global: {
      plugins: [pinia, router, i18n, [PrimeVue, { theme: 'none' }], ToastService],
      directives: { tooltip: Tooltip },
      // PrimeVue's overlays announce that they opened or closed from their transition's hooks.
      stubs: { transition: false },
    },
  } as never)
  i18ns.set(wrapper.vm.$.appContext.app, i18n)
  await flushPromises()
  return { wrapper, router, pinia }
}

type Mounted = { vm: { $: { appContext: { app: object } } } }
type AppI18n = ReturnType<typeof createAppI18n>

// vue-i18n's Node build does not expose the instance on the app, so the mount records it.
const i18ns = new WeakMap<object, AppI18n>()

/** The i18n of an app that `mountShell` mounted. */
export function appI18n(wrapper: Mounted): AppI18n {
  const i18n = i18ns.get(wrapper.vm.$.appContext.app)
  if (!i18n) throw new Error('not mounted by mountShell')
  return i18n
}

/**
 * Switches a mounted app's locale: English is the only one with messages, but numbers and lists
 * follow the locale set.
 */
export function setAppLocale(wrapper: Mounted, locale: string): void {
  appI18n(wrapper).global.locale.value = locale as never
}
