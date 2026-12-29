import type { Locator, Page } from '@playwright/test'

import type { Schemas } from '../../src/api/types'
import { editSeason, openTab, showTab } from '../a11y/steps'
import { openApp, openNaming } from '../support/app'
import { expectNoSidewaysScroll, isPhone, showPart } from '../support/phone'
import { showStates } from '../support/queueStates'
import { expect, test } from '../support/test'

const SMALL = { width: 320, height: 640 }
const PORTRAIT = { width: 360, height: 740 }
const ON_ITS_SIDE = { width: 667, height: 375 }

const LONG_GROUP = 'Star Trek: The Next Generation S03'
// Only Chromium lets a test set the browser's own font size.
const BROWSER_FONT = 'needs the browser’s font setting, which WebKit has no way to change'

/** The browser's font size, which `rem` in the styles and the media queries follows. */
async function browserFont(page: Page, size: number): Promise<void> {
  const session = await page.context().newCDPSession(page)
  await session.send('Page.setFontSizes', { fontSizes: { standard: size } })
}

async function heightOf(target: Locator): Promise<number> {
  return (await target.boundingBox())!.height
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PORTRAIT)
})

test('a long group name is one line, and the open tab keeps its room', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', BROWSER_FONT)
  await page.route('**/api/batch/group', async (route) => {
    const response = await route.fetch()
    const grouping = (await response.json()) as Schemas['BatchGrouping']
    const groups = grouping.groups?.map((group) => ({ ...group, name: LONG_GROUP }))
    await route.fulfill({ response, json: { ...grouping, groups } })
  })
  await editSeason(page)

  const name = page.locator('.group-banner__name')
  const panel = page.locator('.editor-tabs__panels')
  // The window, the browser's font, and the share of the window that the open tab keeps.
  const cases = [
    [SMALL, 16, 0.35],
    [PORTRAIT, 16, 0.35],
    [ON_ITS_SIDE, 16, 0.25],
    [PORTRAIT, 20, 0.25],
  ] as const
  for (const [size, font, share] of cases) {
    // oxlint-disable eslint/no-await-in-loop -- one case after the other
    const where = `${size.width}×${size.height} with a ${font} px font`
    await browserFont(page, font)
    await page.setViewportSize(size)
    await expect.poll(() => isPhone(page)).toBe(true)
    // Under two lines of its 1.2 to 1.5 em, and wide enough to be read.
    await expect.poll(() => heightOf(name), { message: where }).toBeLessThan(2 * font * 1.2)
    const box = (await name.boundingBox())!
    expect(box.width, `${where}: the name`).toBeGreaterThanOrEqual(5 * font)
    await expect
      .poll(async () => (await heightOf(panel)) / size.height, { message: `${where}: the tab` })
      .toBeGreaterThanOrEqual(share)
    await expectNoSidewaysScroll(page, where)
    // oxlint-enable eslint/no-await-in-loop
  }

  await browserFont(page, 16)
  await page.setViewportSize(ON_ITS_SIDE)
  // On its side the banner is one row, on the widest phone too.
  const banner = page.locator('.group-banner')
  await expect.poll(() => heightOf(banner)).toBeLessThan(70)
  await page.setViewportSize({ width: 932, height: 430 })
  await expect.poll(() => heightOf(banner)).toBeLessThan(70)
  await page.setViewportSize(ON_ITS_SIDE)

  await page.setViewportSize(PORTRAIT)
  await name.tap()
  await expect(page.locator('.p-tooltip-text')).toHaveText(LONG_GROUP)
})

/** Whether the first word of `target`'s text shows, clear of the ellipsis that cuts the rest. */
function firstWordShows(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    // This file is type-checked without the DOM library.
    interface Range {
      setStart(node: object, offset: number): void
      setEnd(node: object, offset: number): void
      getBoundingClientRect(): { right: number }
    }
    const doc = Reflect.get(globalThis, 'document') as { createRange(): Range }
    const node = Reflect.get(element, 'firstChild') as { textContent: string }
    const text = node.textContent
    const start = text.length - text.trimStart().length
    const space = text.indexOf(' ', start)
    const range = doc.createRange()
    range.setStart(node, start)
    range.setEnd(node, space < 0 ? text.length : space)
    const box = element.getBoundingClientRect()
    const cut = Reflect.get(element, 'scrollWidth') > Reflect.get(element, 'clientWidth')
    // The ellipsis takes about an em at the end.
    return range.getBoundingClientRect().right <= box.right - (cut ? 10 : 0) + 0.5
  })
}

test('the header is one row only on a phone on its side, with readable selects', async ({
  page,
}) => {
  await openTab(page, 'multitrack.mkv', 'Summary')
  const title = page.locator('.workspace__title')
  const range = page.locator('.workspace__header [data-field="range"]')
  const preset = page.locator('.preset-picker__trigger')
  /** Whether the range stands beside the title, not under it. */
  const oneRow = async () => {
    const [first, second] = [(await title.boundingBox())!, (await range.boundingBox())!]
    return second.y < first.y + first.height
  }

  // Wide enough for one row, but not on its side.
  await page.setViewportSize({ width: 700, height: 900 })
  await expect.poll(() => isPhone(page)).toBe(true)
  await expect.poll(oneRow).toBe(false)
  // A pointer reads a cut name by resting on it.
  await expect(title).toHaveAttribute('title', 'multitrack.mkv')

  for (const size of [ON_ITS_SIDE, { width: 640, height: 360 }, { width: 780, height: 360 }]) {
    // oxlint-disable eslint/no-await-in-loop -- one size after the other
    const where = `${size.width}×${size.height}`
    await page.setViewportSize(size)
    await expect.poll(oneRow, { message: where }).toBe(true)
    for (const select of [range, preset]) {
      const box = (await select.boundingBox())!
      expect(box.width, where).toBeGreaterThanOrEqual(7 * 16 - 1)
    }
    expect(await firstWordShows(range.locator('.range-selector__label')), where).toBe(true)
    expect(await firstWordShows(preset.locator('.preset-picker__current')), where).toBe(true)
    await expect(title).toBeVisible()
    await expectNoSidewaysScroll(page, where)
    // oxlint-enable eslint/no-await-in-loop
  }
})

/** What of the row of tabs lies over the open tab: a scroll button or its shadow. */
function overOpenTab(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    interface Box {
      className: string
      getBoundingClientRect(): { left: number; right: number; width: number }
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelector(selector: string): Box
      querySelectorAll(selector: string): Iterable<Box>
    }
    const styleOf = Reflect.get(globalThis, 'getComputedStyle') as (box: Box) => {
      boxShadow: string
    }
    const tab = doc
      .querySelector('.editor-tabs [role="tab"][aria-selected="true"]')
      .getBoundingClientRect()
    const found: string[] = []
    for (const button of doc.querySelectorAll('.editor-tabs .p-tablist-nav-button')) {
      const box = button.getBoundingClientRect()
      // `rgb(…) x y blur spread`: the shadow reaches its spread and half its blur.
      const lengths = [...styleOf(button).boxShadow.matchAll(/(-?[\d.]+)px/g)]
      const [, , blur = 0, spread = 0] = lengths.map((match) => Number(match[1]))
      const reach = spread + blur / 2
      if (tab.left < box.right + reach && tab.right > box.left - reach) {
        found.push(
          `${button.className}: tab ${tab.left.toFixed(0)}–${tab.right.toFixed(0)}, ` +
            `covered ${(box.left - reach).toFixed(0)}–${(box.right + reach).toFixed(0)}`,
        )
      }
    }
    return found
  })
}

test('the open tab is clear of the scroll buttons and their shadows', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Summary')
  const tabs = [
    'Summary',
    'Dimensions',
    'Filters',
    'Video',
    'Audio',
    'Subtitles',
    'Chapters',
    'Tags',
  ]
  for (const size of [PORTRAIT, SMALL]) {
    // oxlint-disable eslint/no-await-in-loop -- one tab after the other
    await page.setViewportSize(size)
    // Both ways, so that the row has to scroll to each tab from either side.
    for (const tab of [...tabs, ...tabs.toReversed()]) {
      await showTab(page, tab)
      await expect
        .poll(() => overOpenTab(page), { message: `${tab} at ${size.width} px` })
        .toEqual([])
    }
    // oxlint-enable eslint/no-await-in-loop
  }
})

test('the whole queue scrolls on a phone on its side, header and cards', async ({ page }) => {
  await showStates(page)
  await page.setViewportSize({ width: 780, height: 360 })
  const header = page.locator('.queue-view__header')
  await expect(header).toBeInViewport({ ratio: 1 })
  const last = page.locator('.queue-cards [data-job="done"]')
  await last.locator('[data-action="log"]').scrollIntoViewIfNeeded()
  await expect(header).not.toBeInViewport()
  await expect(last.locator('[data-action="log"]')).toBeInViewport({ ratio: 1 })
})

test('the ⓘ before a filter opens its help over the screen, and the list keeps its place', async ({
  page,
}) => {
  await openTab(page, 'multitrack.mkv', 'Filters')
  const row = page.locator('[data-filter="denoise"]')
  const info = row.locator('[data-action="filter-help"]')
  const middle = async (part: string) => {
    const box = (await row.locator(part).boundingBox())!
    return box.y + box.height / 2
  }
  // The ⓘ, the name and the switch stand on one line.
  await info.scrollIntoViewIfNeeded()
  const line = await middle('label')
  expect(Math.abs((await middle('.p-toggleswitch')) - line)).toBeLessThan(1)
  expect(Math.abs((await middle('[data-action="filter-help"] svg')) - line)).toBeLessThan(1)

  const before = (await row.boundingBox())!.y
  await info.tap()
  const panel = page.locator('.filter-help-panel')
  await expect(panel.locator('h2')).toHaveText('Denoise')
  await expect(panel.locator('[data-help="denoise"]')).toBeVisible()
  await expect
    .poll(() => panel.boundingBox())
    .toEqual({ x: 0, y: 0, ...(page.viewportSize() as { width: number; height: number }) })
  await panel.getByRole('button', { name: 'Close' }).tap()
  await expect(panel).toHaveCount(0)
  await expect(info).toBeFocused()
  expect((await row.boundingBox())!.y).toBe(before)
  await expect(row).toHaveAttribute('data-on', 'false')
})

/** The text names a choice the banner shows, not the label it hides. */
async function expectChoiceNamed(where: Locator): Promise<void> {
  await expect(where).toContainText('This file only')
  await expect(where).not.toContainText('Apply edits to')
}

test('the texts name the scope by what the banner shows', async ({ page }) => {
  await editSeason(page)
  const banner = page.locator('.group-banner')
  const shown = page.locator('.p-popover, .p-tooltip-text').last()

  await banner.locator('[data-action="group-help"]').tap()
  await expectChoiceNamed(shown)
  await page.keyboard.press('Escape')

  await showPart(page, 'sources')
  await page.locator('.sources-panel__group-help button').tap()
  await expectChoiceNamed(shown)
  await page.keyboard.press('Escape')

  await showTab(page, 'Summary')
  const output = page.locator('[data-card="output"]')
  await openNaming(output)
  await expectChoiceNamed(output.locator('[data-role="per-file"]'))

  await showTab(page, 'Audio')
  await banner.getByRole('button', { name: /^This file only/ }).tap()
  await page.locator('[data-list="audio"] [data-action="add"]').tap({ force: true })
  const tooltip = page.locator('.p-tooltip-text')
  await expect(tooltip).toContainText('choose Group,')
  await expect(tooltip).not.toContainText('Apply edits to')
})

/** The names of the parts' switch and the header's controls that reach past their box. */
function cutInHeader(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    interface Box {
      tagName: string
      textContent: string
      clientWidth: number
      closest(selector: string): Box | null
      getBoundingClientRect(): { left: number; right: number; width: number }
    }
    const doc = Reflect.get(globalThis, 'document') as {
      documentElement: Box
      querySelectorAll(selector: string): Iterable<Box>
    }
    const found: string[] = []
    for (const label of doc.querySelectorAll('.workspace-parts .p-togglebutton-label')) {
      const button = label.closest('.p-togglebutton')!.getBoundingClientRect()
      const box = label.getBoundingClientRect()
      if (box.left < button.left - 0.5 || box.right > button.right + 0.5) {
        found.push(`${label.textContent} is wider than its button`)
      }
    }
    for (const control of doc.querySelectorAll('.workspace__header button')) {
      const box = control.getBoundingClientRect()
      if (box.width > 0 && (box.left < 0 || box.right > doc.documentElement.clientWidth + 0.5)) {
        found.push(`${control.tagName} ${control.textContent} leaves the screen`)
      }
    }
    return found
  })
}

test('the header cuts no part’s name with twice the browser font', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', BROWSER_FONT)
  await openTab(page, 'multitrack.mkv', 'Summary')
  await browserFont(page, 32)
  for (const size of [SMALL, PORTRAIT, { width: 894, height: 392 }]) {
    // oxlint-disable eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize(size)
    await expect.poll(() => cutInHeader(page), { message: `${size.width} px` }).toEqual([])
    // oxlint-enable eslint/no-await-in-loop
  }
})

test('When done fits a phone with a large browser font', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', BROWSER_FONT)
  await browserFont(page, 20)
  await showStates(page)
  await expect(page.locator('[data-field="when-done"]')).toBeVisible()
  await expectNoSidewaysScroll(page, 'the queue at 360 px with a 20 px font')
})

test('the folder browser keeps its buttons with a large browser font', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', BROWSER_FONT)
  await openApp(page)
  await showPart(page, 'sources')
  await browserFont(page, 20)
  await page.getByRole('button', { name: 'Open folder…' }).tap()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('.file-browser__entry').first().tap()
  await expect(browser.locator('[data-action="confirm"]')).toBeInViewport({ ratio: 1 })
  const summary = await browser.locator('[data-field="summary"]').boundingBox()
  expect(summary!.width, 'the folder is not one letter wide').toBeGreaterThan(160)
})
