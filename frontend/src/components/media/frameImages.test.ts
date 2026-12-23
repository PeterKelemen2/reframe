import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, type EffectScope, shallowRef } from 'vue'

import type { FrameLink } from '@/api/types'

import { forgetFrame, forgetFrames, type Picture, useSettledPicture } from './frameImages'

const requests: { src: string; done(): void; fail(): void }[] = []
let scope: EffectScope

beforeEach(() => {
  forgetFrames()
  requests.length = 0
  scope = effectScope()
  HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
    return new Promise((resolve, reject) => {
      requests.push({ src: this.src, done: resolve, fail: () => reject(new Error('gone')) })
    })
  }
  vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(3840)
  vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockReturnValue(2160)
})
afterEach(() => {
  scope.stop()
  vi.restoreAllMocks()
  Reflect.deleteProperty(HTMLImageElement.prototype, 'decode')
})

const frame = (key: string, sig = 1) =>
  ({ key, kind: 'source', url: `http://server/${key}.png?sig=${sig}` }) as unknown as FrameLink

function viewer(first: Picture | null) {
  const wanted = shallowRef(first)
  const failed = vi.fn<(frame: FrameLink) => void>()
  const settled = scope.run(() => useSettledPicture(() => wanted.value, failed))!
  const urls = () => settled.shown.value?.frames.map(({ url }) => url) ?? null
  const want = async (picture: Picture | null) => {
    wanted.value = picture
    await flushPromises()
  }
  return { ...settled, failed, urls, want }
}

describe('the settled picture', () => {
  it('is the last one until every image of the next one is decoded', async () => {
    const view = viewer({ frames: [frame('a')] })
    expect([view.urls(), view.settled.value]).toEqual([null, false])
    requests[0]!.done()
    await flushPromises()
    expect([view.urls(), view.settled.value]).toEqual([['http://server/a.png?sig=1'], true])

    await view.want({ frames: [frame('a'), frame('b')] })
    // The first image is there already: only the second is asked for.
    expect(requests.map(({ src }) => src)).toEqual([
      'http://server/a.png?sig=1',
      'http://server/b.png?sig=1',
    ])
    expect([view.urls()?.length, view.settled.value]).toEqual([1, false])
    requests[1]!.done()
    await flushPromises()
    expect([view.urls()?.length, view.settled.value]).toEqual([2, true])
  })

  it('shows a frame seen before at once, under the address that is loaded', async () => {
    const view = viewer({ frames: [frame('a')] })
    requests[0]!.done()
    await flushPromises()
    await view.want({ frames: [frame('b')] })
    requests[1]!.done()
    await flushPromises()
    await view.want({ frames: [frame('a', 2)] })
    expect(requests).toHaveLength(2)
    expect([view.urls(), view.settled.value]).toEqual([['http://server/a.png?sig=1'], true])
  })

  it('ignores an image that comes after another frame was chosen', async () => {
    const view = viewer({ frames: [frame('a')] })
    await view.want({ frames: [frame('b')] })
    requests[1]!.done()
    await flushPromises()
    requests[0]!.done()
    await flushPromises()
    expect(view.urls()).toEqual(['http://server/b.png?sig=1'])
  })

  it('names the frame that did not load, and asks for it again once it is wanted again', async () => {
    const view = viewer({ frames: [frame('a'), frame('b')] })
    requests[0]!.done()
    requests[1]!.fail()
    await flushPromises()
    expect(view.failed.mock.calls.map(([bad]) => bad.key)).toEqual(['b'])
    expect(view.urls()).toBeNull()
    forgetFrame(frame('a'))
    await view.want({ frames: [frame('a', 2)] })
    expect(requests).toHaveLength(3)
  })

  it('keeps a limited number of pixels', async () => {
    const view = viewer(null)
    for (let index = 0; index < 20; index += 1) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other, as a user steps
      await view.want({ frames: [frame(`f${index}`)] })
      requests.at(-1)!.done()
      // oxlint-disable-next-line no-await-in-loop
      await flushPromises()
    }
    await view.want({ frames: [frame('f19')] })
    await view.want({ frames: [frame('f10')] })
    expect(requests).toHaveLength(20)
    await view.want({ frames: [frame('f0')] })
    expect(requests).toHaveLength(21)
  })
})
