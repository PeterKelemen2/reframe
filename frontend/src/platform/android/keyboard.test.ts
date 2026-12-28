import { afterEach, describe, expect, it, vi } from 'vitest'

import { keepFieldInView } from './keyboard'

let stop = () => {}

afterEach(() => {
  stop()
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

function field(html: string): { element: HTMLElement; scrolled: ReturnType<typeof vi.fn> } {
  document.body.innerHTML = html
  const element = document.body.firstElementChild as HTMLElement
  const scrolled = vi.fn<() => void>()
  element.scrollIntoView = scrolled
  element.focus()
  return { element, scrolled }
}

function resize(height: number): void {
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true })
  window.dispatchEvent(new Event('resize'))
}

describe('the field above the keyboard', () => {
  it('scrolls the focused field into view when the window gets lower', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
      run(0)
      return 0
    })
    resize(800)
    stop = keepFieldInView()
    const { scrolled } = field('<input type="number" />')
    resize(900)
    resize(900)
    expect(scrolled).not.toHaveBeenCalled()
    resize(400)
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', inline: 'nearest' })
  })

  it('leaves what takes no text alone', () => {
    const frame = vi.spyOn(window, 'requestAnimationFrame')
    resize(800)
    stop = keepFieldInView()
    for (const html of [
      '<input type="checkbox" />',
      '<input type="range" />',
      '<button></button>',
    ]) {
      resize(800)
      const { scrolled } = field(html)
      resize(400)
      expect(scrolled).not.toHaveBeenCalled()
    }
    expect(frame).not.toHaveBeenCalled()
  })
})
