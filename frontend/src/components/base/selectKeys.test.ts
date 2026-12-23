import { flushPromises, mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Select from 'primevue/select'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { installSelectKeys } from './selectKeys'

const PIXEL = 'Mozilla/5.0 (Linux; Android 16; Pixel 7) AppleWebKit/537.36 Chrome/143.0 Mobile'

let remove: (() => void) | undefined

beforeEach(() => {
  vi.spyOn(Navigator.prototype, 'userAgent', 'get').mockReturnValue(PIXEL)
  remove = installSelectKeys()
})

afterEach(() => {
  remove?.()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function mountSelect(editable = false): HTMLElement {
  const wrapper = mount(Select, {
    props: { modelValue: 'a', options: ['a', 'b'], editable, appendTo: 'self' },
    attachTo: document.body,
    global: { plugins: [[PrimeVue, { theme: 'none' }]] },
  })
  return wrapper.get('.p-select-label').element as HTMLElement
}

function press(target: Element, key: string, code = key): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

describe('installSelectKeys, on Android', () => {
  it('lets Tab leave a Select', () => {
    expect(press(mountSelect(), 'Tab').defaultPrevented).toBe(false)
  })

  it('opens a Select with the arrow keys', async () => {
    const label = mountSelect()
    press(label, 'ArrowDown')
    await flushPromises()
    expect(label.getAttribute('aria-expanded')).toBe('true')
  })

  it('lets a hardware keyboard type into an editable Select', () => {
    expect(press(mountSelect(true), 'x', 'KeyX').defaultPrevented).toBe(false)
  })

  it('shows the real browser again after the key', () => {
    press(mountSelect(), 'Tab')
    expect(navigator.userAgent).toBe(PIXEL)
  })
})
