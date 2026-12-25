/**
 * The 44×44 px touch targets of a phone, and the text size of its fields.
 */
import type { APIRequestContext, Page } from '@playwright/test'

import { changeSettings } from './app'
import { expect } from './test'

interface Findings {
  targets: string[]
  fields: string[]
}

/**
 * The controls in `region` that a finger cannot hit on a 44×44 px square around their middle,
 * and the fields whose text is so small that iOS Safari zooms the page when they get the focus.
 */
function measure(page: Page, region: string): Promise<Findings> {
  return page.evaluate(async (selector) => {
    // This file is type-checked without the DOM library.
    interface Box {
      tagName: string
      type?: string
      className: unknown
      textContent: string | null
      labels?: Iterable<Box> | null
      parentElement: Box | null
      firstElementChild: Box | null
      childNodes: Iterable<{ nodeType: number; textContent: string | null }>
      contains(other: Box): boolean
      closest(selector: string): Box | null
      matches(selector: string): boolean
      querySelector(selector: string): Box | null
      querySelectorAll(selector: string): Iterable<Box>
      getAttribute(name: string): string | null
      checkVisibility(options: object): boolean
      scrollIntoView(options: object): void
      getBoundingClientRect(): {
        left: number
        right: number
        top: number
        bottom: number
        width: number
        height: number
      }
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelectorAll(selector: string): Iterable<Box>
      elementFromPoint(x: number, y: number): Box | null
    }
    const styleOf = Reflect.get(globalThis, 'getComputedStyle') as (box: Box) => {
      fontSize: string
      borderTopLeftRadius: string
      borderTopRightRadius: string
      borderBottomLeftRadius: string
      borderBottomRightRadius: string
    }
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page
    const nextFrame = () =>
      new Promise((resolve) => {
        const request = Reflect.get(globalThis, 'requestAnimationFrame') as (
          run: () => void,
        ) => void
        request(() => request(() => resolve(undefined)))
      })

    const CONTROLS = [
      'a[href]',
      'button',
      'input',
      'select',
      'summary',
      'textarea',
      // A finger drags these, not the small handles that the keyboard moves.
      '.crop-overlay__target',
      // A column's heading that sorts.
      'th[aria-sort]',
      ...[
        'button',
        'checkbox',
        'combobox',
        'link',
        'menuitem',
        'menuitemcheckbox',
        'menuitemradio',
        'option',
        'radio',
        'slider',
        'switch',
        'tab',
        'treeitem',
      ].map((role) => `[role="${role}"]`),
    ].join(', ')

    /** The box that a finger aims at for `control`. */
    function boxOf(control: Box): Box {
      // The whole select opens it, not only the text in it.
      const select = control.closest('.p-select, .p-multiselect')
      if (select !== null && control.closest('.p-select-overlay') === null) return select
      const item = control.closest('[role="menuitem"]')
      if (item !== null) return item.querySelector('[data-pc-section="itemcontent"]') ?? item
      // A folder's box holds the rows below it.
      if (control.getAttribute('role') === 'treeitem') {
        if (control.querySelector('[role="treeitem"]') !== null) return control.firstElementChild!
      }
      return control
    }

    /**
     * Smaller on purpose: a link in a sentence (WCAG 2.5.5); the dots of the programme strip's
     * frames, which are one slider; the split's range and the crop's handles, which a finger
     * does not use (it has the picture's grip and targets).
     */
    function excepted(control: Box): boolean {
      const unused = [
        '.programme-strip__dot',
        '.split-compare input[type="range"]',
        '.crop-overlay__handle',
      ]
      if (control.matches(unused.join(', '))) return true
      if (!control.matches('a[href]')) return false
      return [...control.parentElement!.childNodes].some(
        (node) => node.nodeType === 3 && node.textContent!.trim() !== '',
      )
    }

    function shown(box: Box): boolean {
      const rect = box.getBoundingClientRect()
      if (rect.width <= 1 || rect.height <= 1) return false
      if (!box.checkVisibility({ checkVisibilityCSS: true })) return false
      return (
        box.closest(
          '[inert], .rf-sr-only, [data-p-hidden-accessible], [data-p-hidden-focusable]',
        ) === null
      )
    }

    function describe(box: Box): string {
      const classes = String(box.className).trim().split(/\s+/).slice(0, 3).join('.')
      const name = (
        box.getAttribute('aria-label') ??
        box.textContent?.trim().replace(/\s+/g, ' ') ??
        ''
      ).slice(0, 40)
      const action = box.getAttribute('data-action') ?? box.getAttribute('data-field') ?? ''
      const parent = String(box.parentElement?.className ?? '')
        .trim()
        .split(/\s+/)[0]
      return `${parent}>${box.tagName.toLowerCase()}.${classes}[${action}] "${name}"`
    }

    function owns(box: Box, hit: Box): boolean {
      if (box.contains(hit)) return true
      const label = box.closest('label')
      if (label !== null && label.contains(hit)) return true
      return [...(box.labels ?? [])].some((found) => found.contains(hit))
    }

    const targets: string[] = []
    const fields: string[] = []
    const done = new Set<Box>()
    for (const root of doc.querySelectorAll(selector)) {
      for (const control of [root, ...root.querySelectorAll('*')]) {
        if (
          control.matches('input, textarea, select') &&
          !/^(checkbox|radio|range|file|hidden|color)$/.test(control.type ?? '') &&
          shown(control) &&
          parseFloat(styleOf(control).fontSize) < 16
        ) {
          fields.push(`${describe(control)}: ${styleOf(control).fontSize}`)
        }
        if (!control.matches(CONTROLS)) continue
        const off = ':disabled, .p-disabled'
        if (control.matches(off) || control.closest('[aria-disabled="true"]') !== null) continue
        // PrimeVue calls a list's group heading an option.
        if (control.matches('.p-listbox-option-group, .p-select-option-group')) continue
        const box = boxOf(control)
        if (done.has(box) || !shown(box) || excepted(control)) continue
        done.add(box)

        // Where a tap near the edge of the 44 px square lands on something else.
        const miss = (): string | null => {
          const rect = box.getBoundingClientRect()
          const x = rect.left + rect.width / 2
          const y = rect.top + rect.height / 2
          // 20 px from the middle: a joined button lies 1 px over its neighbour. A rounded
          // corner is not part of the box, so the point there is nearer to the middle.
          const style = styleOf(box)
          // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page
          const corner = (dx: number, dy: number, radius: string): number[] => {
            const round = Math.min(parseFloat(radius) || 0, 22)
            const reach = Math.min(20, Math.floor(21 - 0.3 * round))
            return [dx * reach, dy * reach]
          }
          const points = [
            [0, 0],
            [-20, 0],
            [20, 0],
            [0, -20],
            [0, 20],
            corner(-1, -1, style.borderTopLeftRadius),
            corner(1, -1, style.borderTopRightRadius),
            corner(-1, 1, style.borderBottomLeftRadius),
            corner(1, 1, style.borderBottomRightRadius),
          ]
          for (const [dx, dy] of points) {
            const hit = doc.elementFromPoint(x + dx!, y + dy!)
            if (hit !== null && owns(box, hit)) continue
            return (
              `${describe(box)} ${Math.round(rect.width)}×${Math.round(rect.height)} ` +
              `at ${Math.round(x)},${Math.round(y)} (${dx},${dy}) hits ` +
              `${hit === null ? 'nothing' : describe(hit)}`
            )
          }
          return null
        }
        if (miss() === null) continue
        // It may only be at the edge of its scroller, or under what lies over that edge.
        box.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        // oxlint-disable-next-line eslint/no-await-in-loop -- one control after the other
        await nextFrame()
        const found = miss()
        if (found !== null) targets.push(found)
      }
    }
    return { targets, fields }
  }, region)
}

/** Changes the density in the server's settings, and has the open page read them again. */
async function setDensity(page: Page, request: APIRequestContext, density: string): Promise<void> {
  await changeSettings(request, [{ op: 'replace', path: '/appearance/density', value: density }])
  await page.evaluate(async (value) => {
    // This file is type-checked without the DOM library.
    const doc = Reflect.get(globalThis, 'document') as {
      querySelector(selector: string): object
      documentElement: { setAttribute(name: string, value: string): void }
    }
    let store: unknown = doc.querySelector('#app')
    for (const key of ['__vue_app__', 'config', 'globalProperties', '$pinia', '_s']) {
      store = Reflect.get(store as object, key)
    }
    try {
      await (store as Map<string, { load(): Promise<void> }>).get('settings')!.load()
    } catch {
      // Not signed in yet: the page keeps the browser's own choice, so set what it would set.
      doc.documentElement.setAttribute('data-density', value)
    }
  }, density)
  await expect(page.locator(`html[data-density="${density}"]`)).toHaveCount(1)
}

/** Measures `region` as it is, in both densities, and leaves the comfortable one. */
export async function checkTargets(page: Page, where: string, region = '#app'): Promise<void> {
  // A toast would lie on the controls under it.
  if (region !== '.p-toast') {
    await page.locator('.p-toast-close-button').evaluateAll((buttons) => {
      for (const button of buttons) Reflect.get(button, 'click').call(button)
    })
    await expect(page.locator('.p-toast-message')).toHaveCount(0)
  }
  for (const density of ['compact', 'comfortable']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one density after the other
    await setDensity(page, page.request, density)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one density after the other
    const found = await measure(page, region)
    const at = `${where}, ${page.viewportSize()!.width} px, ${density}`
    expect.soft(found.targets, `${at}: smaller than 44×44 px`).toEqual([])
    expect.soft(found.fields, `${at}: iOS zooms on focus`).toEqual([])
  }
}
