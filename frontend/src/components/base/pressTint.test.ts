import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { installPressTint } from './pressTint'

class FakeAnimation extends EventTarget {
  playState = 'running'
  currentTime = 0
  pause = vi.fn<() => void>(() => void (this.playState = 'paused'))
  play = vi.fn<() => void>(() => void (this.playState = 'running'))
  reverse = vi.fn<() => void>()
  updatePlaybackRate = vi.fn<(rate: number) => void>()
}

let animation: FakeAnimation
let remove: () => void

beforeEach(() => {
  vi.useFakeTimers()
  animation = new FakeAnimation()
  // jsdom has no animations.
  Element.prototype.animate = vi.fn<() => Animation>(() => animation as unknown as Animation)
  remove = installPressTint()
})

afterEach(() => {
  remove()
  document.body.replaceChildren()
  Reflect.deleteProperty(Element.prototype, 'animate')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function send(type: string, target: EventTarget, init: PointerEventInit = {}): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'touch',
      ...init,
    }),
  )
}

function show(html: string): HTMLElement {
  document.body.innerHTML = html
  return document.querySelector<HTMLElement>('[data-target]')!
}

const tinted = () => document.querySelector('.rf-press')?.parentElement ?? null

it('tints the innermost control and takes the tint away at its end', () => {
  const icon = show('<div role="treeitem"><button><i data-target></i></button></div>')
  send('pointerdown', icon)
  expect(tinted()).toBe(icon.parentElement)
  expect(icon.parentElement?.hasAttribute('data-pressed')).toBe(true)
  animation.dispatchEvent(new Event('finish'))
  expect(tinted()).toBeNull()
  expect(icon.parentElement?.hasAttribute('data-pressed')).toBe(false)
})

it.each([
  ['a disabled button in a row', '<li role="option"><button disabled data-target></button></li>'],
  ['a field in a row', '<li role="option"><input data-target></li>'],
  ['a text', '<p data-target></p>'],
])('leaves %s plain', (_, html) => {
  send('pointerdown', show(html))
  expect(tinted()).toBeNull()
})

it('tints the box of a checkbox, not its touch target', () => {
  send(
    'pointerdown',
    show('<div class="p-checkbox"><input data-target><div class="p-checkbox-box"></div></div>'),
  )
  expect(tinted()?.className).toBe('p-checkbox-box')
})

it('leaves the mouse and a second finger alone', () => {
  const button = show('<button data-target></button>')
  send('pointerdown', button, { pointerType: 'mouse' })
  send('pointerdown', button, { isPrimary: false })
  expect(tinted()).toBeNull()
})

it('lets the tint of a short tap run, and holds it under a finger that stays', () => {
  const button = show('<button data-target></button>')
  send('pointerdown', button)
  send('pointerup', button)
  vi.advanceTimersByTime(1000)
  expect(animation.pause).not.toHaveBeenCalled()

  send('pointerdown', button)
  vi.advanceTimersByTime(1000)
  expect(animation.playState).toBe('paused')
  send('pointerup', button, { pointerId: 2 })
  expect(animation.playState).toBe('paused')
  send('pointerup', button)
  expect(animation.playState).toBe('running')
})

it('takes the tint back when the finger scrolls the page', () => {
  const button = show('<button data-target></button>')
  send('pointerdown', button)
  animation.currentTime = 30
  send('pointercancel', button)
  expect(animation.reverse).toHaveBeenCalledOnce()
  vi.advanceTimersByTime(1000)
  expect(animation.pause).not.toHaveBeenCalled()
})

it('is there while the finger is, without an animation, where motion is reduced', () => {
  vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
  const button = show('<button data-target></button>')
  send('pointerdown', button)
  expect(tinted()).toBe(button)
  expect(Element.prototype.animate).not.toHaveBeenCalled()
  send('pointerup', button)
  expect(tinted()).toBeNull()
})
