import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import { useSystemStore } from '@/stores/system'

import ConnectionStatus from './ConnectionStatus.vue'
import { mountShell } from './testing'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

async function mountRail() {
  const { wrapper } = await mountShell(ConnectionStatus, { props: { compact: true } })
  mounted.push(wrapper)
  return { wrapper, system: useSystemStore() }
}

describe('the connection in the navigation rail', () => {
  it('shows no unlabelled dot while connected, and a dot with words while not', async () => {
    const { wrapper, system } = await mountRail()
    system.connection = 'open'
    await flushPromises()
    expect(wrapper.find('.rf-status-dot').exists()).toBe(false)
    system.connection = 'reconnecting'
    await flushPromises()
    expect(wrapper.find('.rf-status-dot').attributes('aria-label')).toBe(
      'Connection lost, reconnecting…',
    )
    expect(wrapper.text()).toBe('Reconnecting…')
  })

  it('keeps its live region on the page while connected, so that a loss is announced', async () => {
    const { wrapper, system } = await mountRail()
    system.connection = 'open'
    await flushPromises()
    expect(wrapper.find('[role="status"]').exists()).toBe(true)
  })
})
