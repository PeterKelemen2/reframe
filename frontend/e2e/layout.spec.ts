import type { Locator, Page } from '@playwright/test'

import { openApp, openFile, waitForStore } from './support/app'
import { showStates } from './support/queueStates'
import { expect, test } from './support/test'

// Its encoder is unavailable under the fake FFmpeg: its issue's fix has a long label.
const UNAVAILABLE_PRESET = 'h265-nvenc-1080p'

/** The page's own scroll height and position next to the window's height. */
function pageScroll(page: Page): Promise<{ height: number; top: number; window: number }> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    const doc = Reflect.get(globalThis, 'document') as object
    const root = Reflect.get(doc, 'scrollingElement') as { scrollHeight: number; scrollTop: number }
    const window = Reflect.get(globalThis, 'innerHeight') as number
    return { height: root.scrollHeight, top: root.scrollTop, window }
  })
}

/**
 * The shell is one window high and every column scrolls by itself: a taller page lets the wheel
 * or a scroll into view move the whole shell (rail, header, status bar) out of the window.
 */
async function expectOneWindowHigh(page: Page, where: string): Promise<void> {
  const { height, top, window } = await pageScroll(page)
  expect(height, `${where}: the page's height`).toBeLessThanOrEqual(window)
  expect(top, `${where}: the page's scroll position`).toBe(0)
}

type Rgb = [number, number, number]

type Rgba = [number, number, number, number]

function rgba(css: string): Rgba {
  const [r = 0, g = 0, b = 0, a = 1] = (/\(([^)]+)\)/.exec(css)?.[1] ?? '')
    .split(/[\s,/]+/)
    .map(Number)
  return [r, g, b, a]
}

function over([r, g, b, a]: Rgba, under: Rgb): Rgb {
  return [r * a + under[0] * (1 - a), g * a + under[1] * (1 - a), b * a + under[2] * (1 - a)]
}

/** The colour of the element's fill as painted: its background, faded by its opacity, on what lies under it. */
async function paintedFill(page: Page, selector: string): Promise<Rgb> {
  const painted = await page.evaluate((wanted) => {
    // This file is type-checked without the DOM library.
    interface Box {
      parentElement: Box | null
    }
    const doc = Reflect.get(globalThis, 'document') as { querySelector(s: string): Box | null }
    const style = Reflect.get(globalThis, 'getComputedStyle') as (box: Box) => {
      backgroundColor: string
      opacity: string
    }
    const element = doc.querySelector(wanted)
    if (element === null) throw new Error(`${wanted} is not on the page`)
    const parents: string[] = []
    for (let box = element.parentElement; box !== null; box = box.parentElement) {
      parents.push(style(box).backgroundColor)
    }
    let opacity = 1
    for (let box: Box | null = element; box !== null; box = box.parentElement) {
      opacity *= Number(style(box).opacity)
    }
    return { fill: style(element).backgroundColor, opacity, parents }
  }, selector)
  // What lies under it: its parents' backgrounds, from the first opaque one up.
  const layers = painted.parents.map(rgba)
  const opaque = layers.findIndex((layer) => layer[3] >= 1)
  let under: Rgb = [255, 255, 255]
  for (const layer of layers.slice(0, opaque === -1 ? undefined : opaque + 1).toReversed()) {
    under = over(layer, under)
  }
  const [r, g, b, a] = rgba(painted.fill)
  return over([r, g, b, a * painted.opacity], under)
}

function contrast(one: Rgb, other: Rgb): number {
  const luminance = (rgb: Rgb): number => {
    const [r = 0, g = 0, b = 0] = rgb.map((channel) => {
      const c = channel / 255
      return c <= 0.040_45 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [x, y] = [luminance(one), luminance(other)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Each icon in `buttons` is drawn at the width it asks for. */
async function expectIconsAtFullSize(buttons: Locator, where: string): Promise<void> {
  const icons = await buttons.locator('svg').all()
  expect(icons.length, `${where}: icons`).toBeGreaterThan(0)
  const sizes = await Promise.all(
    icons.map(async (icon) => ({
      asked: Number(await icon.getAttribute('width')),
      drawn: (await icon.boundingBox())?.width,
    })),
  )
  for (const { asked, drawn } of sizes) {
    expect(drawn, `${where}: an icon of ${asked} px`).toBeGreaterThanOrEqual(asked - 0.5)
  }
}

test('the workspace with a file open is one window high, its icons at full size', async ({
  page,
}) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')

  await expect(page.locator('[data-card="tracks"] .summary-track').first()).toBeVisible()
  await expectOneWindowHigh(page, 'Summary')

  await page.getByRole('tab', { name: 'Audio' }).click()
  const rows = page.locator('[data-tab="audio"] .track-row')
  await expect(rows.first()).toBeVisible()
  // The docked strip and the folded source table leave the first output track in sight.
  await expect(rows.first()).toBeInViewport()
  const table = page.locator('[data-tab="audio"] .track-table').first()
  await expect(table).toBeHidden()
  await page.getByRole('button', { name: /^Source tracks/ }).click()
  await expect(table).toBeVisible()
  await expectOneWindowHigh(page, 'Audio')
  await expectIconsAtFullSize(page.locator('.workspace__header .p-button'), 'the header')
  await expectIconsAtFullSize(rows.first().locator('.track-row__buttons'), 'a track row')
})

/**
 * How much of a Video option is painted where the command drawer is: the part of each field
 * that its scroller shows, cut by the drawer's box. 0 when the drawer covers no option.
 */
function optionsUnderDrawer(page: Page): Promise<number> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    interface Rect {
      top: number
      bottom: number
    }
    interface Box {
      getBoundingClientRect(): Rect
      parentElement: Box | null
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelector(selector: string): Box | null
      querySelectorAll(selector: string): Iterable<Box>
    }
    const view = Reflect.get(globalThis, 'getComputedStyle') as (box: Box) => { overflowY: string }
    const drawer = doc.querySelector('.command-preview')?.getBoundingClientRect()
    if (drawer === undefined) return Number.NaN
    let worst = 0
    for (const field of doc.querySelectorAll('[data-tab="video"] .rf-field')) {
      let shown = field.getBoundingClientRect()
      for (let box = field.parentElement; box !== null; box = box.parentElement) {
        if (!['auto', 'scroll', 'hidden', 'clip'].includes(view(box).overflowY)) continue
        const clip = box.getBoundingClientRect()
        shown = { top: Math.max(shown.top, clip.top), bottom: Math.min(shown.bottom, clip.bottom) }
      }
      const under = Math.min(shown.bottom, drawer.bottom) - Math.max(shown.top, drawer.top)
      worst = Math.max(worst, under)
    }
    return worst
  })
}

async function scrollOptionsTo(page: Page, where: 'top' | 'end'): Promise<void> {
  await page.evaluate((to) => {
    // This file is type-checked without the DOM library.
    interface Scroller {
      scrollTop: number
      scrollHeight: number
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelectorAll(selector: string): Iterable<Scroller>
    }
    for (const box of doc.querySelectorAll('.editor-tabs__panels, .video-tab__content')) {
      box.scrollTop = to === 'end' ? box.scrollHeight : 0
    }
  }, where)
}

test('the open command drawer covers no Video option, the options scrolled to the top or the end', async ({
  page,
}) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.getByRole('tab', { name: 'Video' }).click()

  const drawer = page.locator('.command-preview')
  const toggle = drawer.locator('.command-preview__toggle')
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  await expect(drawer.locator('.command-preview__body')).toBeVisible()

  // An option under the drawer cannot be reached by the pointer and keeps a smaller target.
  await scrollOptionsTo(page, 'top')
  await expect.poll(() => optionsUnderDrawer(page), 'scrolled to the top').toBeLessThan(0.5)
  await scrollOptionsTo(page, 'end')
  await expect.poll(() => optionsUnderDrawer(page), 'scrolled to the end').toBeLessThan(0.5)
})

/** The distance between the bottom edges of the editor's panels and of the command drawer. */
async function gapUnderDrawer(page: Page): Promise<number> {
  const panels = await page.locator('.editor-tabs__panels').boundingBox()
  const drawer = await page.locator('.command-preview').boundingBox()
  if (panels === null || drawer === null) return Number.NaN
  return Math.abs(panels.y + panels.height - (drawer.y + drawer.height))
}

async function scrollPanelsTo(page: Page, where: 'top' | 'end'): Promise<void> {
  await page.evaluate((to) => {
    // This file is type-checked without the DOM library.
    interface Panels {
      scrollTop: number
      scrollHeight: number
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelector(selector: string): Panels | null
    }
    const panels = doc.querySelector('.editor-tabs__panels')
    if (panels !== null) panels.scrollTop = to === 'end' ? panels.scrollHeight : 0
  }, where)
}

async function expectDrawerFlush(page: Page, state: string): Promise<void> {
  // A gap under the drawer shows whatever scrolls beneath it.
  await scrollPanelsTo(page, 'top')
  await expect.poll(() => gapUnderDrawer(page), `${state}, at the top`).toBeLessThanOrEqual(1)
  await scrollPanelsTo(page, 'end')
  await expect.poll(() => gapUnderDrawer(page), `${state}, at the end`).toBeLessThanOrEqual(1)
}

test("the command drawer ends at the panel's bottom edge, closed and open", async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.getByRole('tab', { name: 'Video' }).click()

  const toggle = page.locator('.command-preview__toggle')
  await expect(toggle).toBeVisible()
  if ((await toggle.getAttribute('aria-expanded')) === 'true') await toggle.click()
  await expectDrawerFlush(page, 'closed')
  await toggle.click()
  await expect(page.locator('.command-preview__body')).toBeVisible()
  await expectDrawerFlush(page, 'open')
})

test('Settings stays one window high after a section link', async ({ page }) => {
  await openApp(page)
  await page.locator('.nav-rail').getByRole('link', { name: 'Settings' }).click()
  const appearance = page.locator('[data-section="appearance"]')
  await expect(appearance).toBeAttached()
  await expectOneWindowHigh(page, 'Settings')

  await page.locator('[data-section-link="appearance"]').click()
  await expect(appearance).toBeInViewport()
  await expect(page.locator('.nav-rail')).toBeInViewport()
  await expectOneWindowHigh(page, 'Settings after a section link')
})

test('the queue view with a job is one window high', async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await expect(page.locator('.status-bar__add')).toBeEnabled()
  await page.locator('.status-bar__add').click()
  await expect(page.getByText(/^Queued · /)).toBeVisible()

  await page.locator('.nav-rail').getByRole('link', { name: 'Queue' }).click()
  await expect(page.locator('[data-view="queue"] tbody tr').first()).toBeVisible()
  await expectOneWindowHigh(page, 'Queue')
})

for (const width of [1100, 1280, 1440, 1920]) {
  test(`the queue's table shows every column in a window of ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await showStates(page)
    const box = page.locator('.queue-table .p-datatable-table-container')
    const room = await box.evaluate((element) => {
      const { scrollWidth, clientWidth } = element as unknown as Record<string, number>
      return { scrollWidth, clientWidth }
    })
    expect(room.scrollWidth).toBeLessThanOrEqual(room.clientWidth!)
    await Promise.all(
      ['fps', 'speed', 'eta', 'size', 'error'].map((field) =>
        expect(page.locator(`.queue-table [data-field="${field}"]`).first()).toBeInViewport({
          ratio: 1,
        }),
      ),
    )
  })
}

test("the status bar's issue list keeps a message readable beside a long fix", async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.locator('.preset-picker__trigger').click()
  await page.locator(`.preset-picker__list [data-preset="${UNAVAILABLE_PRESET}"]`).click()
  await waitForStore(page, 'editor', 'presetId', UNAVAILABLE_PRESET)

  await page.locator('.validation-summary').click()
  const issue = page
    .locator('.validation-summary__list .rf-issue')
    .filter({ has: page.locator('.rf-issue__fix', { hasText: 'closest match' }) })
  await expect(issue).toHaveCount(1)
  const message = await issue.locator('.rf-issue__message').boundingBox()
  expect(message?.width, 'the message beside the fix').toBeGreaterThan(200)
})

test('a disabled Add to queue does not look like an enabled button, in light and dark', async ({
  page,
}) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.locator('.preset-picker__trigger').click()
  await page.locator(`.preset-picker__list [data-preset="${UNAVAILABLE_PRESET}"]`).click()
  await expect(page.locator('.status-bar__add')).toBeDisabled()

  // An enabled primary button's fill: the add is the status bar's only one.
  await page.evaluate(() => {
    interface Box {
      id: string
      style: { background: string; width: string; height: string }
      append(child: Box): void
    }
    const doc = Reflect.get(globalThis, 'document') as {
      createElement(tag: string): Box
      querySelector(s: string): Box
    }
    const probe = doc.createElement('span')
    probe.id = 'primary-fill'
    probe.style.background = 'var(--p-button-primary-background)'
    probe.style.width = '1px'
    probe.style.height = '1px'
    doc.querySelector('.status-bar__actions').append(probe)
  })
  const fills = async (): Promise<number> =>
    contrast(await paintedFill(page, '.status-bar__add'), await paintedFill(page, '#primary-fill'))
  // Colours change with a short transition: measure once they have settled.
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await expect(page.locator('html')).not.toHaveClass(/reframe-dark/)
  await expect
    .poll(fills, { message: 'light: the disabled fill against the enabled one' })
    .toBeGreaterThanOrEqual(3)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveClass(/reframe-dark/)
  await expect
    .poll(fills, { message: 'dark: the disabled fill against the enabled one' })
    .toBeGreaterThanOrEqual(3)
})

interface InkReport {
  /** The visible blocks filled with the primary colour, by their data-action or class. */
  blocks: string[]
  /** Each checked segment: whether it is filled with the primary colour, and bordered with it. */
  segments: { filled: boolean; bordered: boolean }[]
}

function inkReport(page: Page, segments: string): Promise<InkReport> {
  return page.evaluate((wanted) => {
    // This file is type-checked without the DOM library.
    interface Box {
      className: string
      style: { color: string }
      remove(): void
      getBoundingClientRect(): { width: number; height: number; top: number; bottom: number }
      getAttribute(name: string): string | null
    }
    const doc = Reflect.get(globalThis, 'document') as {
      body: { append(child: Box): void }
      createElement(tag: string): Box
      querySelectorAll(s: string): Iterable<Box>
    }
    const style = Reflect.get(globalThis, 'getComputedStyle') as (box: Box) => {
      color: string
      backgroundColor: string
      boxShadow: string
      borderTopColor: string
      visibility: string
    }
    const height = Reflect.get(globalThis, 'innerHeight') as number
    const probe = doc.createElement('span')
    probe.style.color = 'var(--p-primary-color)'
    doc.body.append(probe)
    const ink = style(probe).color
    probe.remove()
    const blocks: string[] = []
    for (const box of doc.querySelectorAll('#app *')) {
      if (style(box).backgroundColor !== ink || style(box).visibility === 'hidden') continue
      const rect = box.getBoundingClientRect()
      // Marks, dots and the playhead's time flag are not blocks.
      if (rect.width < 24 || rect.height < 24 || rect.bottom < 0 || rect.top > height) continue
      blocks.push(box.getAttribute('data-action') ?? box.className)
    }
    const checked = [...doc.querySelectorAll(wanted)].map((box) => {
      const own = style(box)
      return {
        filled: own.backgroundColor === ink,
        bordered: own.boxShadow.includes(ink) || own.borderTopColor === ink,
      }
    })
    return { blocks, segments: checked }
  }, segments)
}

function expectOneBlock(scheme: string, report: InkReport): void {
  expect(report.blocks, `${scheme}: the ink-filled blocks`).toEqual([
    expect.stringContaining('status-bar__add'),
    expect.stringContaining('status-bar__more'),
  ])
  expect(report.segments, `${scheme}: the checked segments`).toEqual(
    Array.from({ length: 2 }, () => ({ filled: false, bordered: true })),
  )
}

test("the season's Summary has one solid ink block, the status bar's add, in light and dark", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openApp(page)
  await page.getByRole('button', { name: 'Open folder…' }).click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('.file-browser__entry[data-name="Anime.Show.S01.BluRay.x264-GRP"]').click()
  await browser.getByRole('button', { name: 'Choose this folder' }).click()
  await expect(browser).toBeHidden()
  await expect(page.locator('.group-banner [data-action="check-group"]')).toBeVisible()
  await expect(page.locator('.frame-viewer__controls .p-togglebutton-checked')).toHaveCount(1)
  // In the banner's tray the chip inside the option is drawn; in the preview the option itself.
  const segments = [
    '.group-banner .p-togglebutton-checked .p-togglebutton-content',
    '.frame-viewer__controls .p-togglebutton-checked',
  ].join(', ')

  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await expect(page.locator('html')).not.toHaveClass(/reframe-dark/)
  expectOneBlock('light', await inkReport(page, segments))
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await expect(page.locator('html')).toHaveClass(/reframe-dark/)
  expectOneBlock('dark', await inkReport(page, segments))
})

/** Where the editor's tabs lie in their row, in pixels from its left edge. */
async function tabRow(page: Page) {
  const row = page.locator('.editor-tabs .p-tablist-content')
  const box = (await row.boundingBox())!
  const tabs = await page.locator('.editor-tabs [role="tab"]').all()
  const boxes = await Promise.all(tabs.map(async (tab) => (await tab.boundingBox())!))
  return {
    width: box.width,
    scrolls: await row.evaluate((element) => element.scrollWidth > element.clientWidth + 1),
    end: Math.max(...boxes.map((tab) => tab.x + tab.width)) - box.x,
    rows: new Set(boxes.map((tab) => Math.round(tab.y))).size,
  }
}

test('the editor tabs share the whole row, and scroll in one row where they do not fit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 })
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await expect
    .poll(async () => {
      const { width, end } = await tabRow(page)
      return width - end
    })
    .toBeLessThan(2)
  expect((await tabRow(page)).rows).toBe(1)

  // The last tab folds the preview: the row narrows when a tab opens it again.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole('tab', { name: 'Tags' }).click()
  await page.getByRole('tab', { name: 'Video' }).click()
  await expect(page.getByRole('heading', { name: 'Preview', exact: true })).toBeVisible()
  await expect(page.locator('.editor-tabs .p-tablist-nav-button')).toHaveCount(0)

  await page.setViewportSize({ width: 1000, height: 700 })
  await expect.poll(async () => (await tabRow(page)).scrolls).toBe(true)
  expect((await tabRow(page)).rows).toBe(1)
  await page.keyboard.press('Control+8')
  await expect(page.getByRole('tab', { name: 'Tags' })).toBeInViewport({ ratio: 0.9 })
})

test('the wide layout keeps clear of the bars of a tablet', async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  const sides = { top: 40, right: 24, bottom: 30, left: 50 }
  await page.addStyleTag({
    content: `:root { ${Object.entries(sides)
      .map(([side, size]) => `--rf-safe-${side}: ${size}px !important;`)
      .join(' ')} }`,
  })
  const size = page.viewportSize()
  if (size === null) throw new Error('no window')
  const covered = async (part: Locator): Promise<string[]> => {
    const box = await part.boundingBox()
    if (box === null) return ['not shown']
    const free = {
      top: box.y,
      right: size.width - box.x - box.width,
      bottom: size.height - box.y - box.height,
      left: box.x,
    }
    return (Object.keys(sides) as (keyof typeof sides)[]).filter((side) => free[side] < sides[side])
  }
  const links = page.locator('.nav-rail__link')
  await expect.poll(() => covered(links.first()), 'the first link').toEqual([])
  await expect.poll(() => covered(links.last()), 'the last link').toEqual([])
  await expect.poll(() => covered(page.locator('.workspace__header')), 'the header').toEqual([])
  await expect.poll(() => covered(page.locator('.status-bar')), 'the status bar').toEqual([])
  await expectOneWindowHigh(page, 'with bars')

  await page.locator('[data-action="help"]').click()
  const help = page.locator('.help-panel')
  await expect.poll(() => covered(help.locator('.p-drawer-header')), 'Help').toEqual([])
  await expect.poll(() => covered(help.locator('.p-drawer-content')), 'its page').toEqual([])
})
