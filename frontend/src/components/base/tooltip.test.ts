import type { VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'

import { mountBase } from './testing'
import { vTooltip } from './tooltip'

const mounted: VueWrapper[] = []

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  vi.useRealTimers()
  document.body.replaceChildren()
})

function show(template: string, props: Record<string, unknown> = {}) {
  const component = defineComponent({
    props: ['tip', 'other'],
    directives: { tooltip: vTooltip },
    template,
  })
  const wrapper = mountBase(component, { props })
  mounted.push(wrapper)
  return wrapper
}

const PATH = '/media/films/Interstellar.mkv'
const TEXT =
  '<div class="page"><span class="host" v-tooltip.top="tip">Inter… {{ other }}</span></div>'

/** What is on the screen, once every timer has run. */
function tips(): string[] {
  vi.runAllTimers()
  return [...document.querySelectorAll('.p-tooltip')].map((tip) => tip.textContent ?? '')
}

const spoken = () => document.querySelector('[role="status"]')?.textContent ?? null

// jsdom's PointerEvent, where it has one, knows no pointer type.
function send(target: Element, type: string, pointerType: string): void {
  const bubbles = !type.endsWith('enter') && !type.endsWith('leave')
  const event = new MouseEvent(type, { bubbles, cancelable: true })
  if (type.startsWith('pointer') || type === 'click') {
    Object.defineProperty(event, 'pointerType', { value: pointerType })
  }
  target.dispatchEvent(event)
}

/** The events of a tap, in the order of the browsers. A disabled control gets no click. */
function tap(target: Element, { disabled = false, click = 'touch' } = {}): void {
  send(target, 'pointerenter', 'touch')
  for (const type of ['pointerdown', 'pointerup', 'pointerleave']) send(target, type, 'touch')
  send(target, 'mouseenter', '')
  if (disabled) return
  for (const type of ['mousedown', 'mouseup', 'click']) send(target, type, click)
}

function escape(): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
}

describe('a tooltip on a touch screen', () => {
  it('shows on a tap on text, and closes on the second one', () => {
    const host = show(TEXT, { tip: PATH }).find('.host').element
    tap(host)
    expect(tips()).toEqual([PATH])
    expect(spoken()).toBe(PATH)
    tap(host)
    expect(tips()).toEqual([])
    expect(spoken()).toBeNull()
    tap(host)
    expect(tips()).toEqual([PATH])
  })

  it.each([
    ['a tap elsewhere', () => send(document.body, 'pointerdown', 'touch')],
    [
      'a scroll of the box around it',
      () => document.querySelector('.page')!.dispatchEvent(new Event('scroll')),
    ],
    ['a turn of the phone', () => window.dispatchEvent(new Event('resize'))],
  ])('closes on %s', (_name, act) => {
    const host = show(TEXT, { tip: PATH }).find('.host').element
    tap(host)
    expect(tips()).toHaveLength(1)
    act()
    expect(tips()).toEqual([])
    // It is closed, not only out of sight: one tap shows it again.
    tap(host)
    expect(tips()).toEqual([PATH])
  })

  it('closes on Escape, which does not reach the dialog around it', () => {
    const host = show(TEXT, { tip: PATH }).find('.host').element
    const outside = vi.fn<() => void>()
    document.addEventListener('keydown', outside)
    tap(host)
    expect(tips()).toHaveLength(1)
    escape()
    expect(tips()).toEqual([])
    expect(outside).not.toHaveBeenCalled()
    escape()
    expect(outside).toHaveBeenCalledTimes(1)
    document.removeEventListener('keydown', outside)
  })

  it('stays while the text beside it changes, and goes with its own text or its element', async () => {
    const wrapper = show(TEXT, { tip: PATH, other: '1 %' })
    tap(wrapper.find('.host').element)
    expect(tips()).toHaveLength(1)
    await wrapper.setProps({ other: '2 %' })
    expect(tips()).toEqual([PATH])
    await wrapper.setProps({ tip: 'another' })
    expect(tips()).toEqual([])
    tap(wrapper.find('.host').element)
    expect(tips()).toEqual(['another'])
    wrapper.unmount()
    expect(tips()).toEqual([])
    expect(spoken()).toBeNull()
  })

  it('does not show on the tap that makes its button busy', () => {
    const busy = "(event) => event.currentTarget.setAttribute('aria-disabled', 'true')"
    const button = show(`<button v-tooltip.top="tip" @click="${busy}">Add</button>`, { tip: PATH })
    tap(button.element)
    expect(tips()).toEqual([])
    tap(button.element)
    expect(tips()).toEqual([PATH])
  })

  it('shows one at a time', () => {
    const wrapper = show(
      '<div><i class="a" v-tooltip="`one`" /><i class="b" v-tooltip="`two`" /></div>',
    )
    tap(wrapper.find('.a').element)
    expect(tips()).toEqual(['one'])
    tap(wrapper.find('.b').element)
    expect(tips()).toEqual(['two'])
  })

  it.each([
    ['the control itself', '<button class="host" v-tooltip.top="tip">x</button>', '.host'],
    [
      'text in a control',
      '<button><span class="host" v-tooltip.top="tip">x</span></button>',
      '.host',
    ],
    [
      'a wrapper of a control',
      '<span v-tooltip.top="tip"><button class="in">x</button></span>',
      '.in',
    ],
  ])(
    'leaves a tap on a control to the control, with no tooltip after it: %s',
    (_name, html, at) => {
      tap(show(html, { tip: PATH }).find(at).element)
      expect(tips()).toEqual([])
    },
  )

  it.each([
    ['its own', '<button class="at" disabled v-tooltip.top="tip">x</button>'],
    ['of a wrapper', '<span v-tooltip.top="tip"><button class="at" disabled>x</button></span>'],
  ])('says why a control is disabled, by a tooltip %s', (_name, html) => {
    const button = show(html, { tip: 'No file' }).find('.at').element
    tap(button, { disabled: true })
    expect(tips()).toEqual(['No file'])
    tap(button, { disabled: true })
    expect(tips()).toEqual([])
  })

  it('says why a control is disabled that keeps the focus', () => {
    const html = '<button class="at" aria-disabled="true" v-tooltip.top="tip">x</button>'
    tap(show(html, { tip: 'No file' }).find('.at').element)
    expect(tips()).toEqual(['No file'])
  })

  it('takes the click of a finger that the browser calls a mouse', () => {
    const host = show(TEXT, { tip: PATH }).find('.host').element
    tap(host, { click: 'mouse' })
    expect(tips()).toEqual([PATH])
    tap(host, { click: 'mouse' })
    expect(tips()).toEqual([])
  })

  it('shows nothing where there is nothing to say', () => {
    tap(show(TEXT, { tip: undefined }).find('.host').element)
    expect(tips()).toEqual([])
    expect(spoken()).toBeNull()
  })

  it('answers the click of a screen reader, which has no pointer', () => {
    const host = show(TEXT, { tip: PATH }).find('.host').element
    send(host, 'click', '')
    expect(tips()).toEqual([PATH])
  })
})

describe('a tooltip under a mouse', () => {
  it('shows while the mouse is over it, and hides on a click', () => {
    const host = show(TEXT, { tip: PATH }).find('.host').element
    // The last pointer was a finger.
    tap(host)
    tap(host)
    send(host, 'pointerenter', 'mouse')
    send(host, 'mouseenter', 'mouse')
    expect(tips()).toEqual([PATH])
    send(host, 'pointerdown', 'mouse')
    send(host, 'click', 'mouse')
    expect(tips()).toEqual([])
  })

  it('leaves the mouse to the title with the modifier touch', () => {
    const html = '<div><span class="host" v-tooltip.top.touch="tip" :title="tip">x</span></div>'
    const host = show(html, { tip: PATH }).find('.host').element
    send(host, 'pointerenter', 'mouse')
    send(host, 'mouseenter', 'mouse')
    expect(tips()).toEqual([])
    tap(host)
    expect(tips()).toEqual([PATH])
  })
})
