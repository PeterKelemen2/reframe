import { afterEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'

import type { AppShell } from '@/platform/types'

import { closeTopOverlay, installBackButton, watchOverlays } from './backButton'

const stops: (() => void)[] = []
const settle = () => new Promise((resolve) => setTimeout(resolve))

afterEach(() => {
  stops.splice(0).forEach((stop) => stop())
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
})

function overlay(kind: 'dialog-mask' | 'popover', zIndex = 1): HTMLElement {
  const element = document.createElement('div')
  element.className = `p-${kind}`
  element.style.zIndex = String(zIndex)
  element.append(document.createElement('div'))
  document.body.append(element)
  return element
}

function watched(): boolean[] {
  const seen: boolean[] = []
  stops.push(watchOverlays((open) => seen.push(open)))
  return seen
}

describe('the overlays that the app is told of', () => {
  it('are open from the first to the last', async () => {
    const seen = watched()
    const first = overlay('dialog-mask')
    await settle()
    const second = overlay('popover', 2)
    await settle()
    first.remove()
    await settle()
    second.remove()
    await settle()
    expect(seen).toEqual([true, false])
  })

  it('are closed while the last one fades out', async () => {
    const seen = watched()
    const dialog = overlay('dialog-mask')
    await settle()
    dialog.firstElementChild!.classList.add('p-dialog-leave-active')
    await settle()
    expect(seen).toEqual([true, false])
    dialog.remove()
    await settle()
    expect(seen).toEqual([true, false])
  })

  it('include one that is open already', () => {
    overlay('dialog-mask')
    expect(watched()).toEqual([true])
  })

  it('say whether there was one to close', () => {
    expect(closeTopOverlay()).toBe(false)
    overlay('popover')
    expect(closeTopOverlay()).toBe(true)
  })
})

describe('the browser’s close watcher', () => {
  it('leaves Back to an app that tells the page of it, also when it says so late', async () => {
    const made: { destroy: ReturnType<typeof vi.fn> }[] = []
    vi.stubGlobal(
      'CloseWatcher',
      class extends EventTarget {
        destroy = vi.fn<() => void>()
        constructor() {
          super()
          made.push(this)
        }
      },
    )
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    const offered = shallowRef(false)
    stops.push(installBackButton({ has: () => offered.value } as unknown as AppShell))
    overlay('dialog-mask')
    await settle()
    expect(made).toHaveLength(1)
    offered.value = true
    await settle()
    expect(made[0]!.destroy).toHaveBeenCalled()
    overlay('popover', 2)
    await settle()
    expect(made).toHaveLength(1)
  })
})
