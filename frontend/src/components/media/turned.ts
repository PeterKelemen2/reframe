/*
 * The large preview on a phone held upright is drawn a quarter turn clockwise (`data-turned`).
 * The browser tells pointers and boxes in the window's axes: these give them in the picture's.
 */

import { type InjectionKey, type Ref } from 'vue'

/** The controls inside are turned: a list of theirs on the body would not be. */
export const TURNED: InjectionKey<Readonly<Ref<boolean>>> = Symbol('turned')

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

export function isTurned(element: Element): boolean {
  return element.closest('[data-turned]') !== null
}

/** The box of `element` along its own axes. */
export function boxOf(element: Element): Box {
  const { left, top, width, height } = element.getBoundingClientRect()
  return isTurned(element)
    ? { left: top, right: top + height, top: -left - width, bottom: -left }
    : { left, right: left + width, top, bottom: top + height }
}

/** The pointer along the axes of `element`, as `boxOf` has them. */
export function pointerOn(
  element: Element,
  event: { clientX: number; clientY: number },
): { x: number; y: number } {
  return isTurned(element)
    ? { x: event.clientY, y: -event.clientX }
    : { x: event.clientX, y: event.clientY }
}

/** Where the pointer is in `element`, each axis from 0 to 1; `null` for one without a size. */
export function shareOf(
  element: Element,
  event: { clientX: number; clientY: number },
): { x: number; y: number } | null {
  const box = boxOf(element)
  const width = box.right - box.left
  const height = box.bottom - box.top
  if (!(width > 0 && height > 0)) return null
  const { x, y } = pointerOn(element, event)
  return { x: (x - box.left) / width, y: (y - box.top) / height }
}
