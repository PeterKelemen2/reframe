import { useEventListener, useResizeObserver } from '@vueuse/core'
import type { Ref } from 'vue'

import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { isTextField } from '@/editor/focus'

/** The content at the top edge of a scroller: how much of `element` is above it, 0 to 1. */
interface Anchor {
  element: Element
  above: number
}

const IN_FLOW = new Set(['static', 'relative'])

function anchorOf(scroller: HTMLElement): Anchor | null {
  const top = scroller.getBoundingClientRect().top
  let found: Anchor | null = null
  let parent: Element | undefined = scroller
  while (parent !== undefined) {
    const next: Element | undefined = [...parent.children].find((child) => {
      const box = child.getBoundingClientRect()
      return box.height > 0 && box.bottom > top && IN_FLOW.has(getComputedStyle(child).position)
    })
    if (next === undefined) break
    const box = next.getBoundingClientRect()
    found = { element: next, above: (top - box.top) / box.height }
    if (box.top >= top) break
    parent = next
  }
  return found
}

interface Place {
  /** Where the user left the scroller; `null` at its start. */
  anchor: Anchor | null
  /** The offset that `useKeptScroll` set: its scroll event is not the user's. */
  restored: number | null
}

/**
 * Keeps the content at the top of `box`, and of each scroller inside it, in place when a phone
 * is turned or its layout changes to the desktop's and back. The browser keeps the offset in
 * pixels, which is another place in the content at another width, and loses it where the content
 * needs no scrolling.
 */
export function useKeptScroll(box: Readonly<Ref<HTMLElement | null | undefined>>): void {
  const phone = usePhoneLayout()
  let width = 0
  let height = 0
  let wasPhone = phone.value
  const places = new Map<HTMLElement, Place>()

  useEventListener(
    box,
    'scroll',
    (event: Event) => {
      const root = box.value
      const scroller = event.target
      if (!root || !(scroller instanceof HTMLElement)) return
      // The browser moved what is in a box that just changed its size: the observer answers that.
      if (root.clientWidth !== width || root.clientHeight !== height) return
      if (scroller.scrollTop === places.get(scroller)?.restored) return
      const anchor = scroller.scrollTop <= 0 ? null : anchorOf(scroller)
      places.set(scroller, { anchor, restored: null })
    },
    { capture: true, passive: true },
  )

  useResizeObserver(box, () => {
    const root = box.value
    // Not shown: it gets its size, and its place, back later.
    if (!root || root.clientHeight === 0) return
    const turned = width !== 0 && (phone.value || wasPhone)
    width = root.clientWidth
    height = root.clientHeight
    wasPhone = phone.value
    for (const [scroller, place] of places) {
      if (!scroller.isConnected || place.anchor?.element.isConnected === false) {
        places.delete(scroller)
      } else if (turned && place.anchor !== null) {
        const { element, above } = place.anchor
        const content = element.getBoundingClientRect()
        const top = scroller.getBoundingClientRect().top
        scroller.scrollTop += content.top + above * content.height - top
      }
    }
    if (!turned) return
    const focused = document.activeElement
    // The place at the top can leave the field that is typed in outside the box.
    if (focused !== null && isTextField(focused) && root.contains(focused)) {
      focused.scrollIntoView({ block: 'nearest' })
    }
    for (const [scroller, place] of places) {
      if (place.anchor !== null) place.restored = scroller.scrollTop
    }
  })
}
