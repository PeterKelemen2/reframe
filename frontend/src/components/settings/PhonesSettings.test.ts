import type { VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import Select from 'primevue/select'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { configureClient } from '@/api/client'
import { FakeServer, problem, settle } from '@/api/testing/fakes'
import { mountShell } from '@/components/shell/testing'
import { platform } from '@/platform'
import { createAndroidApp } from '@/platform/android'
import { FakeNative } from '@/platform/android/testing'
import { useHelpStore } from '@/stores/help'
import { useToastStore } from '@/stores/toasts'

import PhonesSettings from './PhonesSettings.vue'

const PHONE = {
  id: 'aaaaaaaaaaaaaaaa',
  name: 'Redmi 12',
  created_at: '2026-12-28T10:00:00Z',
  last_result: null,
}
const WAYS = [{ id: 'google' }, { id: 'io.heckel.ntfy', name: 'ntfy' }]

let server: FakeServer
let native: FakeNative
const mounted: VueWrapper[] = []

beforeEach(() => {
  setActivePinia(createPinia())
  server = new FakeServer().on('GET /api/push', { public_key: 'key', devices: [PHONE] })
  configureClient({ baseUrl: 'http://server', token: null, fetch: server.fetch })
})

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  document.body.innerHTML = ''
  platform.app = null
  configureClient({ fetch: null })
})

function inApp(state: Record<string, unknown> = {}): void {
  native = new FakeNative(['push'])
  native.on('pushState', () => ({ ok: true, on: false, ways: [{ id: 'google' }], ...state }))
  platform.app = createAndroidApp(native)
}

async function show() {
  const { wrapper } = await mountShell(PhonesSettings)
  mounted.push(wrapper)
  await settle()
  return wrapper
}

const status = (wrapper: VueWrapper) => wrapper.find('[data-field="phone-status"]').text()
const toggle = (wrapper: VueWrapper) =>
  wrapper.find<HTMLInputElement>('input[type="checkbox"], input[role="switch"]')

async function turnOn(wrapper: VueWrapper): Promise<void> {
  await toggle(wrapper).setValue(true)
  await settle()
}

describe('the phones in Settings', () => {
  it('lists them in a browser, without a switch', async () => {
    const wrapper = await show()
    expect(wrapper.find('[data-field="phone-notifications"]').exists()).toBe(false)
    expect(wrapper.find('[data-phone]').text()).toContain('Redmi 12')
    expect(wrapper.find('[data-field="last-result"]').text()).toBe('Nothing was sent yet')
    expect(wrapper.find('[data-action="phone-remove"]').attributes('aria-label')).toBe(
      'Remove Redmi 12',
    )
    expect(wrapper.text()).toContain('Remove only stops the messages: the phone stays signed in.')
  })

  it('opens the help for a lost phone', async () => {
    const wrapper = await show()
    await wrapper.find('[data-action="lost-phone"]').trigger('click')
    const help = useHelpStore()
    expect(help.open).toBe(true)
    expect(help.place).toEqual({ page: 'deployment', anchor: 'a-lost-phone' })
  })

  it('says when there is none, and why they cannot be read', async () => {
    server.on('GET /api/push', { public_key: 'key', devices: [] })
    let wrapper = await show()
    expect(wrapper.text()).toContain('No phone gets notifications from this server.')
    expect(wrapper.text()).toContain('Turn them on in the Reframe app for Android.')

    server.on('GET /api/push', () => problem(503, 'auth.no_password', 'No password', 'Set one.'))
    wrapper = await show()
    expect(wrapper.find('[role="alert"]').text()).toBe('No password. Set one.')
    expect(wrapper.find('[data-phone]').exists()).toBe(false)
  })

  it('toasts a test that could not be sent', async () => {
    server.on(`POST /api/push/devices/${PHONE.id}/test`, () =>
      problem(409, 'push.not_available', 'Cannot send'),
    )
    const wrapper = await show()
    await wrapper.find('[data-action="phone-test"]').trigger('click')
    await settle()
    expect(useToastStore().items).toMatchObject([
      { summary: 'The test could not be sent', detail: 'Cannot send' },
    ])
  })

  it('shows the waiting and keeps the switch off until the server has the phone', async () => {
    inApp()
    const wrapper = await show()
    await turnOn(wrapper)
    expect(status(wrapper)).toBe(
      'Waiting for the phone. Android may ask you to allow notifications.',
    )
    expect(toggle(wrapper).element.checked).toBe(false)
    expect(toggle(wrapper).element.disabled).toBe(true)
  })

  it.each([
    ['permission_denied', 'Android did not allow notifications.'],
    ['permission_blocked', "Android blocks Reframe's notifications."],
    ['no_service', 'This phone has no way to get notifications'],
    ['no_answer', 'Google did not answer. Open it'],
    ['failed', 'The phone could not be registered. Try again.'],
    ['busy', 'The app is still registering the phone.'],
  ])('says what %s means', async (error, text) => {
    inApp()
    native.on('pushOn', () => ({ ok: false, error }))
    const wrapper = await show()
    await turnOn(wrapper)
    expect(status(wrapper)).toContain(text)
    expect(toggle(wrapper).element.checked).toBe(false)
    expect(wrapper.find('[data-action="phone-settings"]').exists()).toBe(
      error === 'permission_blocked',
    )
  })

  it("opens Android's settings", async () => {
    inApp()
    native.on('pushOn', () => ({ ok: false, error: 'permission_blocked' }))
    const wrapper = await show()
    await turnOn(wrapper)
    await wrapper.find('[data-action="phone-settings"]').trigger('click')
    expect(native.of('pushSettings')).toHaveLength(1)
  })

  it('says what is missing without a way, and offers no switch to turn on', async () => {
    inApp({ ways: [] })
    const wrapper = await show()
    expect(status(wrapper)).toContain('neither Google Play services nor a UnifiedPush app')
    expect(toggle(wrapper).element.disabled).toBe(true)
  })

  it('says that the app does not answer', async () => {
    inApp()
    native.on('pushState', () => ({ ok: false, error: 'failed' }))
    const wrapper = await show()
    expect(status(wrapper)).toBe('The app does not answer.')
    expect(toggle(wrapper).element.disabled).toBe(true)
  })

  it('offers the choice of a way only when there are several, with the warning', async () => {
    inApp()
    let wrapper = await show()
    expect(wrapper.find('[data-field="phone-way"]').exists()).toBe(false)
    inApp({ ways: WAYS, way: 'io.heckel.ntfy' })
    wrapper = await show()
    expect(wrapper.find('[data-field="phone-way"]').text()).toContain('ntfy')
    expect(wrapper.text()).toContain('One way for every server in the app')
  })

  it('says to choose a way again when it did not answer and the one before stays', async () => {
    inApp({ on: true, device: PHONE.id, publicKey: 'key', ways: WAYS, way: 'google' })
    native.on('pushOn', () => ({ ok: false, error: 'no_answer' }))
    const wrapper = await show()
    wrapper.findComponent(Select).vm.$emit('update:modelValue', 'io.heckel.ntfy')
    await settle()
    expect(status(wrapper)).toBe('ntfy did not answer. Open it, then choose it again.')
    expect(toggle(wrapper).element.checked).toBe(true)
    expect(wrapper.find('[data-field="phone-way"]').text()).toContain('Google')
  })
})
