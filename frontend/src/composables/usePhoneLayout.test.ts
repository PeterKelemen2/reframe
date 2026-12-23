import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  document.documentElement.removeAttribute('data-layout')
})

describe('the phone layout', () => {
  it('follows the window: the attribute for the styles and the ref for the components', async () => {
    const listeners: (() => void)[] = []
    const query = {
      matches: false,
      addEventListener: (_: string, run: () => void) => listeners.push(run),
    }
    vi.stubGlobal('matchMedia', () => query)
    const { initPhoneLayout, usePhoneLayout } = await import('./usePhoneLayout')
    initPhoneLayout()
    const phone = usePhoneLayout()
    expect([phone.value, document.documentElement.dataset.layout]).toEqual([false, 'desktop'])
    query.matches = true
    for (const run of listeners) run()
    expect([phone.value, document.documentElement.dataset.layout]).toEqual([true, 'phone'])
  })
})
