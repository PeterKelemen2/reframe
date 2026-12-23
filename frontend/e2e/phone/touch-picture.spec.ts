/* oxlint-disable eslint/no-await-in-loop -- one finger: its gestures take turns */
import type { Locator, Page } from '@playwright/test'

import { editSeason, openTab, showTab } from '../a11y/steps'
import { openApp, openFile, waitForStore } from '../support/app'
import { expectNoSidewaysScroll, showPart } from '../support/phone'
import { expect, test } from '../support/test'
import { Fingers, middle, type Point } from '../support/touch'

// Touch as the browser itself handles it: only Chromium lets a test send it.
const REAL_TOUCH = 'needs real touch input, which WebKit has no way to send'

const SMALL = { width: 320, height: 640 }
const PORTRAIT = { width: 360, height: 740 }
const ON_ITS_SIDE = { width: 780, height: 360 }

type Edge = 'top' | 'bottom' | 'left' | 'right'
const EDGES: Edge[] = ['top', 'bottom', 'left', 'right']

const scroller = (page: Page) => page.locator('.preview-panel__content')
const scrollTop = (page: Page) => scroller(page).evaluate((node) => node.scrollTop)
const handle = (page: Page, edge: Edge) => page.locator(`[data-crop-handle="${edge}"]`)
const target = (page: Page, edge: Edge) => page.locator(`[data-crop-target="${edge}"]`)
const undo = (page: Page) => page.locator('[data-action="undo"]')

async function crop(page: Page, edge: Edge): Promise<number> {
  return Number(await handle(page, edge).getAttribute('aria-valuenow'))
}

/** How far the page is from where it started: the panel, the frame's box, the page and its zoom. */
function places(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    interface Box {
      scrollTop: number
      scrollLeft: number
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelectorAll(s: string): Iterable<Box>
    }
    const view = Reflect.get(globalThis, 'visualViewport') as {
      scale: number
      pageTop: number
      pageLeft: number
    }
    const boxes = [...doc.querySelectorAll('.preview-panel__content, .scroll-stage')]
    return [
      ...boxes.flatMap((box) => [box.scrollTop, box.scrollLeft]),
      view.pageTop,
      view.pageLeft,
      view.scale,
    ]
  })
}

/** letterbox.mkv (bars of 22 and 24 rows) in manual crop, in the Preview part. */
async function manualCrop(page: Page): Promise<void> {
  await openTab(page, 'letterbox.mkv', 'Dimensions')
  await expect(page.locator('[data-line="detection"]')).toContainText('Detected')
  await page
    .locator('[data-control="crop-mode"]')
    .getByRole('button', { name: 'Manual', exact: true })
    .tap()
  await showPart(page, 'preview')
  await expect(handle(page, 'top')).toHaveAttribute('aria-valuenow', '22')
}

/** Shows the picture whole: a finger does not reach what is scrolled away. */
async function bringIn(box: Locator): Promise<void> {
  await box.evaluate((node: { scrollIntoView(options: object): void }) =>
    node.scrollIntoView({ block: 'center' }),
  )
}

async function splitView(page: Page): Promise<Locator> {
  await openTab(page, 'letterbox.mkv', 'Filters')
  await showPart(page, 'preview')
  const frame = page.locator('.preview-panel .split-compare__frame')
  await expect(frame).toBeVisible()
  await bringIn(frame)
  return frame
}

const position = async (page: Page) =>
  Number(await page.locator('.preview-panel .split-compare__range').inputValue())

for (const size of [SMALL, ON_ITS_SIDE])
  test(`a finger drags each crop edge at ${size.width} px, one undo step each, and nothing scrolls`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', REAL_TOUCH)
    await page.setViewportSize(size)
    await manualCrop(page)
    await bringIn(page.locator('.frame-viewer__picture'))
    const fingers = await Fingers.on(page)
    const start = await places(page)
    const inward = { top: [0, 30], bottom: [0, -30], left: [30, 0], right: [-30, 0] } as const
    const picture = (await page.locator('.frame-viewer__picture').boundingBox())!

    for (const edge of EDGES) {
      const before = await crop(page, edge)
      const from = await middle(target(page, edge))
      const [dx, dy] = inward[edge]
      await fingers.drag(from, [from[0] + dx, from[1] + dy])
      // The edge moves as far as the finger, wherever on the target it was taken.
      const moved = (30 * 320) / picture.width
      const after = await crop(page, edge)
      expect(Math.abs(after - before - moved), `${edge}: ${before} to ${after}`).toBeLessThan(3)
      expect(await places(page), edge).toEqual(start)
      await undo(page).tap()
      await expect(handle(page, edge)).toHaveAttribute('aria-valuenow', String(before))
    }
  })

/** The targets that are too small, outside the picture, or covered by another one. */
function badTargets(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    interface Box {
      left: number
      top: number
      right: number
      bottom: number
      width: number
      height: number
    }
    interface Node {
      getAttribute(name: string): string
      getBoundingClientRect(): Box
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelectorAll(selector: string): Iterable<Node>
      querySelector(selector: string): Node
      elementFromPoint(x: number, y: number): unknown
    }
    const picture = doc.querySelector('.frame-viewer__picture').getBoundingClientRect()
    const findings: string[] = []
    for (const node of doc.querySelectorAll('[data-crop-target]')) {
      const name = node.getAttribute('data-crop-target')
      const box = node.getBoundingClientRect()
      const found = new Set<string>()
      if (box.width < 44 || box.height < 44) found.add('is too small')
      if (
        box.left < picture.left - 0.5 ||
        box.right > picture.right + 0.5 ||
        box.top < picture.top - 0.5 ||
        box.bottom > picture.bottom + 0.5
      ) {
        found.add('is cut off')
      }
      for (const x of [box.left + 2, (box.left + box.right) / 2, box.right - 2]) {
        for (const y of [box.top + 2, (box.top + box.bottom) / 2, box.bottom - 2]) {
          if (doc.elementFromPoint(x, y) !== node) found.add('is covered')
        }
      }
      const pill = doc.querySelector(`[data-crop-handle="${name}"]`).getBoundingClientRect()
      const inside =
        pill.left >= box.left - 0.5 &&
        pill.right <= box.right + 0.5 &&
        pill.top >= box.top - 0.5 &&
        pill.bottom <= box.bottom + 0.5
      if (!inside) found.add('has its handle elsewhere')
      for (const what of found) findings.push(`${name} ${what}`)
    }
    return findings
  })
}

test('each crop handle has a target of its own, at the picture’s edge and close together too', async ({
  page,
}) => {
  await page.setViewportSize(SMALL)
  await manualCrop(page)
  const picture = page.locator('.frame-viewer__picture')
  const check = async (when: string): Promise<void> => {
    for (const size of [SMALL, ON_ITS_SIDE]) {
      await page.setViewportSize(size)
      await bringIn(picture)
      await expect
        .poll(() => badTargets(page), { message: `${when}, ${size.width} px` })
        .toEqual([])
    }
  }
  await check('as detected')
  await handle(page, 'top').press('Home')
  await handle(page, 'bottom').press('Home')
  await check('no crop')
  // Two rows are left, at the bottom of the picture, then two columns of them, in the corner.
  await handle(page, 'top').press('End')
  await check('a line')
  await handle(page, 'left').press('End')
  await check('a corner')
})

test('the magnified view keeps clear of the finger, and goes with it', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  await page.setViewportSize(SMALL)
  await manualCrop(page)
  const loupe = page.locator('[data-crop-loupe]')
  const fingers = await Fingers.on(page)
  for (const size of [SMALL, ON_ITS_SIDE]) {
    await page.setViewportSize(size)
    await bringIn(page.locator('.frame-viewer__picture'))
    for (const edge of EDGES) {
      const from = await middle(target(page, edge))
      const to: Point = [from[0] + 4, from[1] + 4]
      await fingers.press(from)
      await fingers.move(to)
      const where = `${edge} at ${size.width} px`
      await expect(loupe, where).toBeInViewport({ ratio: 1 })
      const box = (await loupe.boundingBox())!
      const apart = Math.hypot(box.x + box.width / 2 - to[0], box.y + box.height / 2 - to[1])
      expect(apart - box.width / 2, where).toBeGreaterThan(20)
      await fingers.lift()
      await expect(loupe, where).toHaveCount(0)
    }
  }
})

test('a second finger, a taken touch and a turn of the phone leave the crop at its last edge', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  await page.setViewportSize(PORTRAIT)
  await manualCrop(page)
  const picture = page.locator('.frame-viewer__picture')
  await bringIn(picture)
  const fingers = await Fingers.on(page)
  const loupe = page.locator('[data-crop-loupe]')

  await test.step('a second finger moves no other edge', async () => {
    const top = await middle(target(page, 'top'))
    const bottom = await middle(target(page, 'bottom'))
    await fingers.press(top)
    await fingers.press(bottom)
    await fingers.move([bottom[0], bottom[1] - 24], 1)
    expect(await crop(page, 'bottom')).toBe(24)
    await fingers.lift()
    await expect(loupe).toHaveCount(0)
  })

  await test.step('a touch that the system takes ends the drag', async () => {
    const before = await crop(page, 'top')
    const from = await middle(target(page, 'top'))
    await fingers.press(from)
    await fingers.move([from[0], from[1] + 20])
    await fingers.cancel()
    const kept = await crop(page, 'top')
    expect(kept).toBeGreaterThan(before)
    await expect(loupe).toHaveCount(0)
    await undo(page).tap()
    await expect(handle(page, 'top')).toHaveAttribute('aria-valuenow', String(before))
  })

  await test.step('a turn ends the drag, and the next one works', async () => {
    const from = await middle(target(page, 'left'))
    await fingers.press(from)
    await fingers.move([from[0] + 24, from[1]])
    const kept = await crop(page, 'left')
    expect(kept).toBeGreaterThan(0)
    await page.setViewportSize(ON_ITS_SIDE)
    await expect.poll(async () => (await picture.boundingBox())!.width).toBeLessThan(300)
    await fingers.move([from[0] + 60, from[1]])
    expect(await crop(page, 'left')).toBe(kept)
    await fingers.lift()

    await bringIn(picture)
    const again = await middle(target(page, 'left'))
    await fingers.drag(again, [again[0] + 24, again[1]])
    expect(await crop(page, 'left')).toBeGreaterThan(kept)
  })
})

test('two fingers on the picture zoom the page', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  await page.setViewportSize(PORTRAIT)
  await manualCrop(page)
  const [x, y] = await middle(target(page, 'top'))
  const fingers = await Fingers.on(page)
  // One of them on a crop handle.
  await fingers.press([x, y])
  await fingers.press([x + 40, y + 60])
  await fingers.move([x + 120, y + 200], 1)
  await fingers.lift()
  await expect.poll(async () => (await places(page)).at(-1)).toBeGreaterThan(1.2)
})

test('a finger moves the split, and scrolls the page past it up and down', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  await page.setViewportSize(PORTRAIT)
  const frame = await splitView(page)
  const fingers = await Fingers.on(page)
  const box = (await frame.boundingBox())!
  const at = (part: number): Point => [box.x + box.width * part, box.y + box.height / 2]
  const start = await places(page)

  await fingers.drag(at(0.5), at(0.8))
  expect(await position(page)).toBe(80)
  // From anywhere on the picture, as with a mouse.
  await fingers.drag(at(0.6), at(0.25))
  expect(await position(page)).toBe(25)
  await fingers.tap(at(0.6))
  await expect.poll(() => position(page)).toBe(60)
  expect(await places(page)).toEqual(start)

  const [x, y] = at(0.3)
  await fingers.drag([x, y], [x + 6, y - 90])
  await expect.poll(() => scrollTop(page)).toBeGreaterThan(40)
  expect(await position(page)).toBe(60)
})

test('a finger pans a zoomed frame, and takes the split by its line there', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  // Low enough that the frame at 200 % is higher than its box.
  await page.setViewportSize({ width: 360, height: 480 })
  const frame = await splitView(page)
  await page.locator('.preview-panel [data-field="zoom"] [role="combobox"]').tap()
  await page.getByRole('option', { name: '200 %' }).tap()
  const stage = page.locator('.preview-panel [data-field="stage"]')
  const panned = () => stage.evaluate((node) => [node.scrollLeft, node.scrollTop])
  await expect.poll(async () => (await frame.boundingBox())!.width).toBeGreaterThan(600)
  await bringIn(stage)
  const before = await scrollTop(page)
  const [x, y] = await middle(stage)
  const fingers = await Fingers.on(page)

  await fingers.drag([x + 60, y], [x - 60, y])
  await expect.poll(async () => (await panned())[0]).toBeGreaterThan(80)
  await fingers.drag([x + 60, y + 40], [x + 60, y - 40])
  await expect.poll(async () => (await panned())[1]).toBeGreaterThan(40)
  expect(await position(page)).toBe(50)
  expect(await scrollTop(page)).toBe(before)

  const left = await panned()
  const line = await middle(page.locator('.preview-panel [data-part="grip"]'))
  await fingers.drag([line[0], y], [line[0] + 60, y])
  expect(await position(page)).toBeGreaterThan(55)
  expect(await panned()).toEqual(left)
})

test('a finger moves through the programme, and scrolls the page past it up and down', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  await page.setViewportSize(PORTRAIT)
  await editSeason(page)
  await showPart(page, 'preview')
  const strip = page.locator('.preview-panel .programme-strip')
  const row = strip.locator('[data-row="frames"] .programme-strip__track')
  await expect(row).toBeVisible()
  await bringIn(strip)
  const fingers = await Fingers.on(page)
  const box = (await row.boundingBox())!
  expect(box.height).toBeGreaterThanOrEqual(44)
  const at = (part: number): Point => [box.x + box.width * part, box.y + box.height / 2]
  const start = await places(page)

  await fingers.drag(at(0.1), at(0.75))
  await waitForStore(page, 'preview', 'index', 7)
  await fingers.tap(at(0.25))
  await waitForStore(page, 'preview', 'index', 2)
  expect(await places(page)).toEqual(start)

  const lane = strip.locator('[data-field="lane"]')
  const froms = [at(0.6), await middle(lane.nth(1))]
  for (const [x, y] of froms) {
    const from = await scrollTop(page)
    await fingers.drag([x, y], [x + 6, y + 80])
    await expect.poll(() => scrollTop(page)).toBeLessThan(from - 30)
    await fingers.drag([x, y], [x + 6, y - 80])
  }
  await waitForStore(page, 'preview', 'index', 2)
})

test('a tap on a lane shows its track in the editor', async ({ page }) => {
  await page.setViewportSize(PORTRAIT)
  await openTab(page, 'multitrack.mkv', 'Summary')
  await showPart(page, 'preview')
  const lane = page.locator('.preview-panel [data-field="lane"]').nth(1)
  expect((await lane.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await lane.tap()
  await expect(page.getByRole('tab', { name: 'Audio' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.workspace-parts [aria-pressed="true"]')).toHaveText('Edit')
})

test('the range is set with taps', async ({ page }) => {
  await page.setViewportSize(SMALL)
  await openApp(page)
  await openFile(page, 'chapters.mkv', 'output')
  await page.locator('.range-selector__trigger').tap()
  const popover = page.locator('.range-popover')
  // The word, not the button before it.
  await popover.getByText('Chapters', { exact: true }).tap()
  await waitForStore(page, 'editor', 'range.kind', 'chapters')
  await popover.getByRole('combobox', { name: 'From' }).tap()
  await page.getByRole('option').nth(1).tap()
  await waitForStore(page, 'editor', 'range.start', 2)
  await expect(popover).toBeVisible()
  await popover.getByText('Seconds', { exact: true }).tap()
  await popover.locator('input[type="text"]').first().fill('0:01')
  await popover.locator('input[type="text"]').last().tap()
  await waitForStore(page, 'editor', 'range.start', 1)
  await page.locator('.workspace__header').tap({ position: { x: 5, y: 5 } })
  await expect(popover).toBeHidden()
})

/** The browser draws the page as it is: a test cannot turn the device, nor size a full screen. */
async function withoutFullScreen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const root = Reflect.get(globalThis, 'Element') as { prototype: object }
    Object.defineProperty(root.prototype, 'requestFullscreen', { value: undefined })
  })
}

/** The turn leaves a rounding error in WebKit. */
const WHOLE = { ratio: 0.99 }

test('the large preview covers the screen on its side: the picture, the time under it, the rest beside', async ({
  page,
}) => {
  await withoutFullScreen(page)
  await page.setViewportSize(SMALL)
  await openTab(page, 'multitrack.mkv', 'Summary')
  await showPart(page, 'preview')
  const dialog = page.locator('.preview-dialog')
  for (const size of [SMALL, PORTRAIT, ON_ITS_SIDE]) {
    await page.setViewportSize(size)
    await page.locator('[data-action="enlarge"]').tap()
    const picture = dialog.locator('.frame-viewer__picture')
    await expect(picture).toBeInViewport(WHOLE)
    await expect.poll(() => dialog.boundingBox()).toEqual({ x: 0, y: 0, ...size })
    await expect(page.locator('.p-tooltip')).toHaveCount(0)
    // Upright, it is drawn a quarter turn clockwise: its right is down, its bottom to the left.
    const upright = size.height > size.width
    // The column that scrolls down in the turned preview scrolls sideways on the screen.
    if (!upright) await expectNoSidewaysScroll(page, `the large preview at ${size.width} px`)
    const spare = await dialog
      .locator('.frame-viewer__rest')
      .evaluate((node) => node.clientWidth - node.scrollWidth)
    expect(spare).toBe(0)
    const along = async (part: Locator) => {
      const { x, y, width, height } = (await part.boundingBox())!
      return upright
        ? { left: y, right: y + height, top: -x - width, bottom: -x }
        : { left: x, right: x + width, top: y, bottom: y + height }
    }
    const shown = await along(picture)
    const time = await along(dialog.locator('[data-row="frames"]'))
    const views = await along(dialog.locator('[data-field="view-mode"]'))
    expect(time.top).toBeGreaterThanOrEqual(shown.bottom)
    expect(views.left).toBeGreaterThanOrEqual(shown.right)
    await expect(dialog.locator('[data-row="frames"]')).toBeInViewport(WHOLE)
    await expect(dialog.locator('[data-field="view-mode"]')).toBeInViewport(WHOLE)
    // Most of the height is the picture's, or the whole width of its column.
    const { width } = (await dialog.locator('.frame-viewer__stage').boundingBox())!
    expect(shown.bottom - shown.top).toBeGreaterThan(
      Math.min(0.5 * Math.min(size.width, size.height), 0.5 * width),
    )
    await dialog.getByRole('button', { name: 'Close' }).tap()
    await expect(dialog).toHaveCount(0)
  }
})

test('on an upright phone, a finger works in the turned preview along the picture', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  await withoutFullScreen(page)
  await page.setViewportSize(PORTRAIT)
  await manualCrop(page)
  await page.locator('[data-action="enlarge"]').tap()
  const dialog = page.locator('.preview-dialog')
  const picture = dialog.locator('.frame-viewer__picture')
  await expect(picture).toBeInViewport({ ratio: 1 })
  const fingers = await Fingers.on(page)

  // The top edge is at the right: inward is to the left.
  const size = (await picture.boundingBox())!
  const from = await middle(dialog.locator('[data-crop-target="top"]'))
  await fingers.drag(from, [from[0] - 30, from[1]])
  const top = Number(await dialog.locator('[data-crop-handle="top"]').getAttribute('aria-valuenow'))
  expect(Math.abs(top - 22 - (30 * 180) / size.width)).toBeLessThan(3)

  // The time runs down the screen.
  const frames = (await dialog
    .locator('[data-row="frames"] .programme-strip__track')
    .boundingBox())!
  const x = frames.x + frames.width / 2
  await fingers.drag([x, frames.y + 4], [x, frames.y + frames.height * 0.62])
  await expect(dialog.locator('[data-field="position"]')).toContainText('Frame 7 of 10')

  await dialog.locator('[data-field="view-mode"]').getByText('Split', { exact: true }).tap()
  const grip = dialog.locator('[data-part="grip"]')
  await expect(grip).toBeVisible()
  const split = (await grip.boundingBox())!
  const middleX = split.x + split.width / 2
  await fingers.drag([middleX, split.y + split.height / 2], [middleX, split.y + split.height * 0.8])
  await expect(dialog.locator('.split-compare__range')).toHaveValue('80')

  // A list opens in the turned view, and under its field.
  await dialog.locator('[data-field="zoom"] .p-select').tap()
  await dialog.locator('.p-select-overlay').getByText('200 %').tap()
  await expect(dialog.locator('[data-field="zoom"]')).toContainText('200 %')
})

test('a frame seen before is there at once, and no half-loaded picture is shown', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium lets a test slow the network down')
  await openTab(page, 'letterbox.mkv', 'Filters')
  await showPart(page, 'preview')
  const panel = page.locator('.preview-panel')
  const pictures = panel.locator('.split-compare__after')
  await expect(pictures).toBeVisible()
  // Slow files: the word that a frame is on its way shows until they are there.
  // Not with a route: that turns the browser's cache off.
  const network = await page.context().newCDPSession(page)
  await network.send('Network.enable')
  await network.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 700,
    downloadThroughput: -1,
    uploadThroughput: -1,
  })
  const loaded = () =>
    page.evaluate(
      () =>
        (
          performance.getEntriesByType('resource') as { name: string; transferSize?: number }[]
        ).filter(({ name, transferSize = 0 }) => name.includes('.png') && transferSize > 0).length,
    )
  const before = await loaded()
  const renders: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/preview/render')) renders.push(request.url())
  })
  const first = await pictures.getAttribute('src')
  const dots = panel.locator('[data-row="frames"] button')
  await dots.nth(3).focus()
  await dots.nth(3).press('Enter')
  const waiting = panel.locator('[data-state="rendering"]')
  await expect(waiting).toBeVisible()
  await expect(pictures).toHaveAttribute('src', first!)
  await expect(waiting).toHaveCount(0)
  await expect(pictures).not.toHaveAttribute('src', first!)
  expect([(await loaded()) - before, renders.length]).toEqual([2, 1])

  await dots.nth(0).press('Enter')
  await expect(pictures).toHaveAttribute('src', first!)
  await expect(waiting).toHaveCount(0)
  expect([(await loaded()) - before, renders.length]).toEqual([2, 1])
})

test('on its side, the views, the zoom and most of the picture are in sight together', async ({
  page,
}) => {
  await page.setViewportSize(ON_ITS_SIDE)
  await openTab(page, 'multitrack.mkv', 'Summary')
  await showPart(page, 'preview')
  await expect(page.locator('.frame-viewer__picture')).toBeInViewport({ ratio: 0.9 })
  await expect(page.locator('[data-field="view-mode"]')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.preview-panel [data-field="zoom"]')).toBeInViewport({ ratio: 1 })
})

/** The events of a finger alone: the browser takes no part, and neither scrolls nor zooms. */
async function drag(at: Locator, [dx, dy]: Point): Promise<void> {
  const [x, y] = await middle(at)
  const finger = { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 }
  await at.dispatchEvent('pointerdown', { ...finger, clientX: x, clientY: y })
  await at.dispatchEvent('pointermove', { ...finger, clientX: x + dx / 2, clientY: y + dy / 2 })
  await at.dispatchEvent('pointermove', { ...finger, clientX: x + dx, clientY: y + dy })
  await at.dispatchEvent('pointerup', { ...finger, clientX: x + dx, clientY: y + dy })
}

test('the crop edge and the split follow the pointer events of a finger (synthetic)', async ({
  page,
}) => {
  await page.setViewportSize(PORTRAIT)
  await manualCrop(page)
  const top = target(page, 'top')
  await drag(top, [0, 30])
  expect(await crop(page, 'top')).toBeGreaterThan(40)

  await showTab(page, 'Filters')
  await showPart(page, 'preview')
  const grip = page.locator('.preview-panel [data-part="grip"]')
  await expect(grip).toBeVisible()
  const box = (await grip.boundingBox())!
  await drag(grip, [box.width / 4, 0])
  await expect.poll(() => position(page)).toBe(75)
})
