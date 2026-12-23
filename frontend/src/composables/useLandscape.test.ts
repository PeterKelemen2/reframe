import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope, ref } from 'vue'

import { useLandscape } from './useLandscape'

let scope: EffectScope
let full: Element | null
const lock = vi.fn<(orientation: string) => Promise<void>>()

function setFull(element: Element | null): void {
  full = element
  document.dispatchEvent(new Event('fullscreenchange'))
}

beforeEach(() => {
  scope = effectScope()
  full = null
  lock.mockReset().mockResolvedValue()
  Object.defineProperty(document, 'fullscreenElement', { get: () => full, configurable: true })
  document.documentElement.requestFullscreen = vi.fn<() => Promise<void>>(async () =>
    setFull(document.documentElement),
  )
  document.exitFullscreen = vi.fn<() => Promise<void>>(async () => setFull(null))
  vi.stubGlobal('screen', { orientation: { lock } })
})
afterEach(() => {
  scope.stop()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'fullscreenElement')
})

const view = () => {
  const open = ref(true)
  return { open, ...scope.run(() => useLandscape(open))! }
}

describe('a view on its side', () => {
  it('turns the screen in full screen, and gives both back', async () => {
    const { open, enter, leave } = view()
    await enter()
    expect(full).toBe(document.documentElement)
    expect(lock).toHaveBeenCalledWith('landscape')
    await leave()
    expect(full).toBeNull()
    // The view closed itself: the end of its full screen changes nothing.
    expect(open.value).toBe(true)
  })

  it('closes when Back ends the full screen', async () => {
    const { open, enter } = view()
    await enter()
    setFull(null)
    expect(open.value).toBe(false)
  })

  it('stays open where the browser does not turn the screen', async () => {
    lock.mockRejectedValue(new Error('NotSupportedError'))
    const { open, enter } = view()
    await enter()
    expect([open.value, full]).toEqual([true, document.documentElement])
  })

  it("leaves the user's own full screen alone", async () => {
    full = document.body
    const { open, enter, leave } = view()
    await enter()
    await leave()
    expect(document.documentElement.requestFullscreen).not.toHaveBeenCalled()
    setFull(null)
    await flushPromises()
    expect(open.value).toBe(true)
  })
})
