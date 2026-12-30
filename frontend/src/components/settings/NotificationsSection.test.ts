import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import { useSystemStore } from '@/stores/system'

import NotificationsSection from './NotificationsSection.vue'
import PhonesSettings from './PhonesSettings.vue'
import { mountSettings, refusal, systemInfo } from './testing'

const mounted: VueWrapper[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

async function mountNotifications() {
  const result = await mountSettings(NotificationsSection, { info: systemInfo({ mode: 'web' }) })
  mounted.push(result.wrapper)
  return result
}

describe('the Notifications section', () => {
  it('switches the job notifications at once', async () => {
    const { wrapper, server } = await mountNotifications()
    await wrapper.find('[data-field="notifications"] input').trigger('change')
    await flushPromises()
    expect(server.patches).toEqual([
      [{ op: 'replace', path: '/queue/notifications', value: false }],
    ])
  })

  it('names the reason of a refusal without issues', async () => {
    const { wrapper, server } = await mountNotifications()
    server.refuse = () => refusal(403, 'settings.forbidden', 'Not here')
    await wrapper.find('[data-field="notifications"] input').trigger('change')
    await flushPromises()
    expect(wrapper.find('.rf-field__issue').text()).toContain('Not here')
  })

  it.each([
    ['web', false, true],
    ['web', true, true],
    ['desktop', false, false],
  ] as const)(
    'asks a %s server (container: %s) for its phones only once it is known to be a web one',
    async (mode, container, shown) => {
      const { wrapper, server } = await mountSettings(NotificationsSection, {
        setup: () => (useSystemStore().info = null),
      })
      mounted.push(wrapper)
      const asked = () => server.requests.filter((request) => request.path === '/api/push').length
      await flushPromises()
      expect(asked()).toBe(0)
      expect(wrapper.findComponent(PhonesSettings).exists()).toBe(false)

      useSystemStore().info = systemInfo({ mode, container })
      await flushPromises()
      expect(wrapper.findComponent(PhonesSettings).exists()).toBe(shown)
      expect(asked()).toBe(shown ? 1 : 0)
    },
  )
})
