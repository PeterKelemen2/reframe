/* oxlint-disable unicorn/consistent-function-scoping -- the function is copied into the page alone */
import type { PanelsApi } from '../panelsApi'

/** Runs in the page as an init script, so everything it uses is inside. */
export function installPanels(): void {
  const heights = new Map<Element, number>()
  const limited = new Set<Element>()
  let windowHeight = window.innerHeight

  function scrolls(element: Element): boolean {
    const { overflowY, visibility } = getComputedStyle(element)
    return (overflowY === 'auto' || overflowY === 'scroll') && visibility !== 'hidden'
  }

  function panels(root: ParentNode): Element[] {
    const inside = [...root.querySelectorAll('*')]
    if (root instanceof Element) inside.unshift(root)
    return inside.filter((element) => element.clientHeight > 40 && scrolls(element))
  }

  function frames(count: number): Promise<void> {
    return new Promise((resolve) => {
      const next = (left: number): void => {
        if (left === 0) resolve()
        else requestAnimationFrame(() => next(left - 1))
      }
      next(count)
    })
  }

  const api: PanelsApi = {
    hidden(scope) {
      const root = scope === null ? document : [...document.querySelectorAll(scope)].at(-1)
      if (root === undefined) return 0
      const hidden =
        scope === null ? [document.documentElement.scrollHeight - window.innerHeight] : []
      const added = window.innerHeight - windowHeight
      windowHeight = window.innerHeight
      for (const panel of panels(root)) {
        const grown = panel.clientHeight - (heights.get(panel) ?? -Infinity)
        if (added > 0 && grown < added / 4) limited.add(panel)
        heights.set(panel, panel.clientHeight)
        if (!limited.has(panel)) hidden.push(panel.scrollHeight - panel.clientHeight)
      }
      // Rounded line heights hide a pixel or two that nobody misses.
      const cut = hidden.filter((pixels) => pixels > 4)
      return cut.length > 0 ? Math.min(...cut) : 0
    },
    layout() {
      const sizes = [...document.querySelectorAll('body *')].map((element) => element.scrollHeight)
      return sizes.join(' ')
    },
    hovered() {
      const last = [...document.querySelectorAll(':hover')].at(-1)
      return last !== undefined && !last.contains(document.elementFromPoint(0, 0))
    },
    scroll(target) {
      for (const panel of panels(document)) if (panel.scrollTop !== 0) panel.scrollTop = 0
      if (window.scrollY !== 0) window.scrollTo(0, 0)
      if (target !== null) document.querySelector(target)?.scrollIntoView({ block: 'start' })
    },
    async settled() {
      await document.fonts.ready
      await Promise.all([...document.images].map((image) => image.decode().catch(() => undefined)))
      // PrimeVue leaves the class on the mask of an open dialog.
      const moving = '[class*="-enter-active"]:not(.p-overlay-mask), [class*="-leave-active"]'
      const end = performance.now() + 5000
      // oxlint-disable-next-line eslint/no-await-in-loop -- frame after frame
      while (document.querySelector(moving) !== null && performance.now() < end) await frames(1)
      await frames(2)
    },
  }
  // The name is `PANELS_GLOBAL` of panelsApi.ts; this function cannot import it at run time.
  Reflect.set(window, '__reframePanels', api)
}
