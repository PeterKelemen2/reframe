import { describe, expect, it } from 'vitest'

import { boxOf, pointerOn, shareOf } from './turned'

/** A box of 400 × 200 that starts 10 px from the left and 20 px from the top of the window. */
function element(turned: boolean): HTMLElement {
  const outer = document.createElement('div')
  if (turned) outer.dataset.turned = ''
  const inner = document.createElement('div')
  outer.append(inner)
  const [width, height] = turned ? [200, 400] : [400, 200]
  inner.getBoundingClientRect = () => new DOMRect(10, 20, width, height)
  return inner
}

describe('where a pointer is in the picture', () => {
  it('follows the window while the picture is upright', () => {
    const at = { clientX: 110, clientY: 170 }
    expect(shareOf(element(false), at)).toEqual({ x: 0.25, y: 0.75 })
    expect(pointerOn(element(false), at)).toEqual({ x: 110, y: 170 })
  })

  it('follows the picture that is turned clockwise: its start is up, its top is to the right', () => {
    const picture = element(true)
    expect(shareOf(picture, { clientX: 210, clientY: 20 })).toEqual({ x: 0, y: 0 })
    expect(shareOf(picture, { clientX: 60, clientY: 120 })).toEqual({ x: 0.25, y: 0.75 })
    const { left, right, top, bottom } = boxOf(picture)
    expect([right - left, bottom - top]).toEqual([400, 200])
  })

  it('is nowhere in an element without a size', () => {
    expect(shareOf(document.createElement('div'), { clientX: 1, clientY: 1 })).toBeNull()
  })
})
