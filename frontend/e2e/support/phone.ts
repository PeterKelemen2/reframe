import { expect, type Page } from '@playwright/test'

/** Whether the page has the phone layout (`usePhoneLayout`); wait for the app first. */
export function isPhone(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    const doc = Reflect.get(globalThis, 'document') as {
      documentElement: { getAttribute(name: string): string | null }
    }
    return doc.documentElement.getAttribute('data-layout') === 'phone'
  })
}

/** Shows a part of the workspace on a phone; a desktop shows all of them. */
export async function showPart(page: Page, part: 'sources' | 'edit' | 'preview'): Promise<void> {
  if (!(await isPhone(page))) return
  const button = page.locator(`.workspace-parts [data-part="${part}"]`)
  // The pressed one ignores a click.
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
}

/**
 * The boxes that may scroll sideways inside themselves. A box is added here only when its
 * content is a table, a row of tabs or code that would lose its meaning when wrapped.
 */
const OWN_SCROLLERS = [
  '.editor-tabs .p-tablist-viewport',
  'pre',
  // The row of section links, and the log: FFmpeg's own lines, which wrapped would not align.
  '.settings-view__nav',
  '.job-log__scroller',
  '.matrix .p-virtualscroller',
  '.rule-table__scroll',
  '.defaults-preview__scroll',
  '.help-panel__article > table',
  '.track-table__scroll',
]

/** What of the page is wider than the screen: a scroller, or an element cut off or pushed out. */
export function sidewaysFindings(page: Page): Promise<string[]> {
  // A page wider than the device makes a mobile browser zoom out and report a wider window.
  const width = page.viewportSize()?.width ?? 0
  return page.evaluate(
    ({ screen, own }) => {
      // This file is type-checked without the DOM library.
      interface Box {
        tagName: string
        className: unknown
        parentElement: Box | null
        scrollWidth: number
        clientWidth: number
        closest(selector: string): Box | null
        matches(selector: string): boolean
        getBoundingClientRect(): { left: number; right: number; width: number; height: number }
      }
      const doc = Reflect.get(globalThis, 'document') as {
        documentElement: Box
        querySelectorAll(selector: string): Iterable<Box>
      }
      const styleOf = Reflect.get(globalThis, 'getComputedStyle') as (box: Box) => {
        overflowX: string
        textOverflow: string
        visibility: string
      }
      const allowed = own.join(', ')
      const name = (box: Box): string =>
        `${box.tagName.toLowerCase()}.${String(box.className).trim().split(/\s+/).join('.')}`
      const found: string[] = []
      if (doc.documentElement.scrollWidth > screen) {
        found.push(`the page is ${doc.documentElement.scrollWidth} px wide`)
      }
      for (const box of doc.querySelectorAll('body *')) {
        // Read by screen readers only, and parts of a picture inside an svg.
        if (box.closest('.rf-sr-only, svg') !== null || box.closest(allowed) !== null) continue
        const rect = box.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        const style = styleOf(box)
        if (style.visibility === 'hidden') continue
        const scrolls = style.overflowX === 'auto' || style.overflowX === 'scroll'
        if (scrolls && box.scrollWidth > box.clientWidth + 1) {
          found.push(`${name(box)} scrolls sideways: ${box.scrollWidth} in ${box.clientWidth} px`)
        }
        if (rect.right <= screen + 1 && rect.left >= -1) continue
        // Text that ends in an ellipsis is cut on purpose, and its box still goes on.
        let cut = false
        for (let up = box.parentElement; up !== null && !cut; up = up.parentElement) {
          cut = styleOf(up).textOverflow === 'ellipsis'
        }
        if (!cut) {
          found.push(`${name(box)} lies from ${rect.left.toFixed(0)} to ${rect.right.toFixed(0)}`)
        }
      }
      return found.slice(0, 12)
    },
    { screen: width, own: OWN_SCROLLERS },
  )
}

/** Fails when the page, or a box in it that is not in `OWN_SCROLLERS`, scrolls sideways. */
export async function expectNoSidewaysScroll(page: Page, where: string): Promise<void> {
  await expect.poll(() => sidewaysFindings(page), { message: `${where}: too wide` }).toEqual([])
}
