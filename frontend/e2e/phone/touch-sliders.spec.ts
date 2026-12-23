/* oxlint-disable eslint/no-await-in-loop -- one finger: its gestures take turns */
import type { Locator, Page } from '@playwright/test'

import { openTab } from '../a11y/steps'
import { waitForStore } from '../support/app'
import { expect, test } from '../support/test'
import { Fingers, middle, type Point } from '../support/touch'

// Touch as the browser itself handles it: only Chromium lets a test send it.
const REAL_TOUCH = 'needs real touch input, which WebKit has no way to send'

const PORTRAIT = { width: 360, height: 740 }
const FILE = 'multitrack.mkv'
/** Beside the handle's middle, still on its target. */
const BESIDE = 16

const quality = (page: Page) => page.locator('.quality-slider .p-slider-handle')
const speed = (page: Page) => page.locator('.speed-preset .p-slider-handle')
const drc = (page: Page) => page.locator('.track-field__slider .p-slider-handle').first()
const undo = (page: Page) => page.locator('[data-action="undo"]')
const track = (handle: Locator) => handle.locator('xpath=..')

const SLIDERS = [
  { name: 'quality', tab: 'Video', handle: quality },
  { name: 'dynamic range', tab: 'Audio', handle: drc },
]

/** The job in the editor, as text. */
function job(page: Page): Promise<string> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    const doc = Reflect.get(globalThis, 'document') as { querySelector(s: string): unknown }
    let value = doc.querySelector('#app')
    for (const key of ['__vue_app__', 'config', 'globalProperties', '$pinia', '_s'])
      value = Reflect.get(value as object, key)
    const editor = (value as Map<string, { job: unknown }>).get('editor')
    return JSON.stringify(editor?.job)
  })
}

/** How far the tab is scrolled: the Video tab scrolls itself, the others in the panels' box. */
const scrollTop = (page: Page) =>
  page
    .locator('.editor-tabs__panels, .video-tab__content')
    .evaluateAll((boxes) => boxes.reduce((sum, box) => sum + box.scrollTop, 0))

const attribute = async (handle: Locator, name: string) => Number(await handle.getAttribute(name))
const value = (handle: Locator) => attribute(handle, 'aria-valuenow')

async function bringIn(target: Locator): Promise<void> {
  await target.evaluate((node: { scrollIntoView(options: object): void }) =>
    node.scrollIntoView({ block: 'center' }),
  )
}

async function open(page: Page, tab: string, handle: Locator): Promise<Fingers> {
  await page.setViewportSize(PORTRAIT)
  await openTab(page, FILE, tab)
  await expect(handle).toBeVisible()
  // The crop detection writes into the job by itself.
  await waitForStore(page, 'editor', 'job.dimensions.crop.rect.top', 0)
  await bringIn(handle)
  return Fingers.on(page)
}

for (const { name, tab, handle: find } of SLIDERS)
  test(`a finger on the ${name} slider's handle scrolls, drags from where it is, and taps nothing`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', REAL_TOUCH)
    const handle = find(page)
    const fingers = await open(page, tab, handle)
    const before = await job(page)
    const start = await value(handle)

    await test.step('up and down scrolls', async () => {
      for (const beside of [BESIDE, -BESIDE, 0]) {
        await bringIn(handle)
        const from = await scrollTop(page)
        const [x, y] = await middle(handle)
        await fingers.drag([x + beside, y], [x + beside + 6, y - 90])
        await expect.poll(() => scrollTop(page)).toBeGreaterThan(from + 40)
        expect(await job(page), `from ${beside} px beside the middle`).toBe(before)
      }
    })

    await bringIn(handle)
    const [x, y] = await middle(handle)
    const grab: Point = [x + BESIDE, y]

    await test.step('a tap changes nothing', async () => {
      await fingers.tap(grab)
      expect(await job(page)).toBe(before)
      await expect(handle).toBeFocused()
    })

    await test.step('sideways moves the value as far as the finger, as one undo step', async () => {
      const scale =
        (await attribute(handle, 'aria-valuemax')) - (await attribute(handle, 'aria-valuemin'))
      const width = (await track(handle).boundingBox())!.width
      const top = await scrollTop(page)
      await fingers.drag(grab, [grab[0] + 60, y + 20])
      expect(Math.abs((await value(handle)) - start - (60 / width) * scale)).toBeLessThan(0.21)
      expect(await scrollTop(page)).toBe(top)
      await undo(page).tap()
      await expect.poll(() => job(page)).toBe(before)
      await expect(undo(page)).toBeDisabled()
    })

    await test.step('a tap on the track sets the value there', async () => {
      const box = (await track(handle).boundingBox())!
      await fingers.tap([box.x + box.width * 0.75, box.y + box.height / 2])
      await expect
        .poll(async () => Math.abs((await middle(handle))[0] - box.x - box.width * 0.75))
        .toBeLessThan(3)
    })
  })

test('a drag that the system takes leaves the value as it was, with nothing to undo', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  const fingers = await open(page, 'Video', quality(page))
  const before = await job(page)
  for (const handle of [quality(page), speed(page)]) {
    await bringIn(handle)
    const [x, y] = await middle(handle)
    await fingers.press([x, y])
    await fingers.move([x + 80, y])
    expect(await job(page)).not.toBe(before)
    await fingers.cancel()
    await expect.poll(() => job(page)).toBe(before)
    await expect(undo(page)).toBeDisabled()
  }
})

test('two fingers, one of them on a handle, zoom the page and leave the value', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', REAL_TOUCH)
  const handle = quality(page)
  const fingers = await open(page, 'Video', handle)
  const before = await job(page)
  const [x, y] = await middle(handle)
  await fingers.press([x, y])
  await fingers.press([x + 40, y + 60])
  await fingers.move([x + 120, y + 200], 1)
  await fingers.lift()
  const zoom = () =>
    page.evaluate(() => (Reflect.get(globalThis, 'visualViewport') as { scale: number }).scale)
  await expect.poll(zoom).toBeGreaterThan(1.2)
  expect(await job(page)).toBe(before)
})

test('the recommended band is drawn where its values are on the track, close under it', async ({
  page,
}) => {
  await page.setViewportSize(PORTRAIT)
  await openTab(page, FILE, 'Video')
  const handle = quality(page)
  await expect(handle).toBeVisible()
  await bringIn(handle)
  const bar = (await track(handle).boundingBox())!
  const band = page.locator('.quality-slider [data-band]')
  const box = (await band.boundingBox())!
  const [low, high] = (await band.innerText()).match(/\d+(\.\d+)?/g)!.map(Number)
  const min = await attribute(handle, 'aria-valuemin')
  const scale = (await attribute(handle, 'aria-valuemax')) - min
  const at = (rf: number) => bar.x + ((rf - min) / scale) * bar.width
  expect(Math.abs(box.x - at(low!))).toBeLessThanOrEqual(1)
  expect(Math.abs(box.x + box.width - at(high!))).toBeLessThanOrEqual(1)
  expect(box.y - bar.y - bar.height).toBeLessThan(20)
})
