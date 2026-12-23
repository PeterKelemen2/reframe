import { mount, type VueWrapper } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Slider from 'primevue/slider'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { installSliderTouch } from './sliderTouch'

/** 0 to 100 on a track of 200 px from x = 0: 2 px are one step. */
const WIDTH = 200

let remove: (() => void) | undefined
let slider: VueWrapper
let handle: HTMLElement

beforeEach(() => {
  remove = installSliderTouch()
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(WIDTH)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (!this.matches('.p-slider-handle')) return new DOMRect(0, 0, WIDTH, 3)
    const middle = (Number(this.getAttribute('aria-valuenow')) / 100) * WIDTH
    return new DOMRect(middle - 10, -10, 20, 20)
  })
  slider = mount(Slider, {
    props: {
      modelValue: 50,
      'onUpdate:modelValue': (modelValue: unknown) => slider.setProps({ modelValue }),
    },
    attachTo: document.body,
    global: { plugins: [[PrimeVue, { theme: 'none' }]] },
  }) as VueWrapper
  handle = slider.get('.p-slider-handle').element as HTMLElement
})

afterEach(() => {
  slider.unmount()
  remove?.()
  vi.restoreAllMocks()
})

type Point = readonly [x: number, y: number]

async function touch(type: string, ...points: Point[]): Promise<void> {
  const event = new Event(type, { bubbles: true })
  const touches = points.map(([x, y]) => ({ clientX: x, clientY: y, pageX: x, pageY: y }))
  Object.defineProperty(event, 'touches', { value: touches })
  handle.dispatchEvent(event)
  await slider.vm.$nextTick()
}

async function mouse(type: string, x: number): Promise<void> {
  const event = new MouseEvent(type, { bubbles: true })
  Object.defineProperty(event, 'pageX', { value: x })
  handle.dispatchEvent(event)
  await slider.vm.$nextTick()
}

const value = () => Number(handle.getAttribute('aria-valuenow'))
const emitted = (name: string) => slider.emitted(name) ?? []

describe('installSliderTouch', () => {
  it('moves the value as far as a finger goes sideways, from where it was', async () => {
    await touch('touchstart', [116, 0])
    expect(document.activeElement).toBe(handle)
    await touch('touchmove', [136, 5])
    expect(value()).toBe(60)
    await touch('touchmove', [96, 40])
    expect(value()).toBe(40)
    await touch('touchend')
    expect(emitted('slideend')).toEqual([[expect.objectContaining({ value: 40 })]])
  })

  it('leaves the value to a finger that goes up or down, wherever it goes then', async () => {
    await touch('touchstart', [116, 0])
    await touch('touchmove', [120, -12])
    await touch('touchmove', [180, -20])
    await touch('touchend')
    expect(emitted('update:modelValue')).toEqual([])
    expect(emitted('slideend')).toEqual([])
  })

  it('takes a finger that hardly moves as a tap', async () => {
    await touch('touchstart', [116, 0])
    await touch('touchmove', [121, 3])
    await touch('touchend')
    expect(emitted('update:modelValue')).toEqual([])
    expect(emitted('slideend')).toEqual([])
  })

  it('puts the value back when the browser takes the touch', async () => {
    await touch('touchstart', [116, 0])
    await touch('touchmove', [156, 0])
    expect(value()).toBe(70)
    await touch('touchcancel')
    expect(value()).toBe(50)
    expect(emitted('slideend')).toEqual([])
    await touch('touchmove', [176, 0])
    expect(value()).toBe(50)
  })

  it('leaves the value to two fingers', async () => {
    await touch('touchstart', [116, 0])
    await touch('touchmove', [116, 0], [160, 60])
    await touch('touchmove', [90, 0], [200, 90])
    expect(emitted('update:modelValue')).toEqual([])
  })

  it('still puts the handle’s middle under a mouse', async () => {
    await mouse('mousedown', 108)
    await mouse('mousemove', 110)
    expect(value()).toBe(55)
    await mouse('mouseup', 110)
    expect(emitted('slideend')).toHaveLength(1)
  })
})
