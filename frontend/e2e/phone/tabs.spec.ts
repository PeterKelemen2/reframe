import type { Locator, Page } from '@playwright/test'

import { choosePreset, editSeason, openAdvanced, openTab, showTab } from '../a11y/steps'
import { expand, openCommand, openNaming, waitForStore } from '../support/app'
import { expectNoSidewaysScroll } from '../support/phone'
import { expect, test } from '../support/test'

const NARROW = { width: 320, height: 640 }
const PORTRAIT = { width: 360, height: 740 }
const ON_ITS_SIDE = { width: 780, height: 360 }
const DESKTOP = { width: 1280, height: 800 }

/** The controls of the open tab whose value is cut, or that reach out of the tab. */
function cutValues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    interface Box {
      className: unknown
      textContent: string | null
      value?: string
      scrollWidth: number
      clientWidth: number
      closest(selector: string): Box | null
      querySelectorAll(selector: string): Iterable<Box>
      getBoundingClientRect(): { left: number; right: number; width: number }
    }
    const doc = Reflect.get(globalThis, 'document') as { querySelector(selector: string): Box }
    const panels = doc.querySelector('.editor-tabs__panels')
    const tab = panels.getBoundingClientRect()
    const controls = [
      'input:not([type="checkbox"]):not([role="switch"])',
      '.p-select-label',
      '.p-togglebutton',
      // An icon's button holds an empty label, which overflows it unseen.
      '.p-button:not(.p-button-icon-only)',
      '.stream-option__rest',
      '.track-metadata__summary',
    ]
    const found: string[] = []
    for (const box of panels.querySelectorAll(controls.join(', '))) {
      // A table that scrolls in its own box.
      if (box.closest('.track-table__scroll') !== null) continue
      const rect = box.getBoundingClientRect()
      if (rect.width === 0) continue
      const clipped = box.clientWidth > 0 && box.scrollWidth > box.clientWidth + 1
      if (clipped || rect.left < tab.left - 1 || rect.right > tab.right + 1) {
        const name = `${String(box.className)} "${box.value ?? box.textContent?.trim() ?? ''}"`
        found.push(`${name} ${box.scrollWidth}/${box.clientWidth} at ${rect.left}-${rect.right}`)
      }
    }
    return found
  })
}

async function fitsAtEverySize(page: Page, tab: string): Promise<void> {
  for (const size of [NARROW, PORTRAIT, ON_ITS_SIDE]) {
    const where = `${tab} at ${size.width}×${size.height}`
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize(size)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expectNoSidewaysScroll(page, where)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expect.poll(() => cutValues(page), { message: `${where}: cut` }).toEqual([])
  }
  await page.setViewportSize(PORTRAIT)
}

async function rectOf(locator: Locator) {
  const rect = await locator.boundingBox()
  expect(rect).not.toBeNull()
  return rect!
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PORTRAIT)
})

test('every tab of a file fits, with its folded parts open', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Summary')
  const output = page.locator('[data-card="output"]')
  await openNaming(output)
  await expand(output.getByRole('button', { name: 'Parsed name' }))
  await fitsAtEverySize(page, 'Summary')

  await showTab(page, 'Dimensions')
  await expand(page.getByRole('button', { name: 'Advanced', exact: true }))
  await fitsAtEverySize(page, 'Dimensions')

  await showTab(page, 'Filters')
  for (const filter of ['denoise', 'colorspace']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one filter after the other
    await page.locator(`[data-filter="${filter}"] input[role="switch"]`).click()
  }
  await fitsAtEverySize(page, 'Filters')

  await showTab(page, 'Video')
  await openAdvanced(page)
  await fitsAtEverySize(page, 'Video')

  await showTab(page, 'Audio')
  await page.locator('[data-metadata="audio[0].metadata"] [data-action="metadata-toggle"]').click()
  await fitsAtEverySize(page, 'Audio')

  await showTab(page, 'Subtitles')
  await page.locator('[data-action="add-external"]').click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('.file-browser__entry[data-name="text-subs.en.srt"]').click()
  await browser.locator('[data-action="confirm"]').click()
  await expect(page.locator('[data-list="subtitles"] .track-row')).toHaveCount(4)
  await fitsAtEverySize(page, 'Subtitles')

  await showTab(page, 'Tags')
  await fitsAtEverySize(page, 'Tags')
})

test("a subtitle file of the phone's own goes to the server and becomes a track", async ({
  page,
}) => {
  await openTab(page, 'multitrack.mkv', 'Subtitles')
  const rows = page.locator('[data-list="subtitles"] .track-row')
  await expect(rows).toHaveCount(3)
  const chosen = page.waitForEvent('filechooser')
  await page.locator('[data-action="upload-external"]').tap()
  const text = '1\n00:00:00,500 --> 00:00:01,800\nHello\n\n2\n00:00:02,000 --> 00:00:03,000\nBye\n'
  await (
    await chosen
  ).setFiles([
    { name: 'My film.hu.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(text) },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('no subtitles') },
  ])
  await expect(rows).toHaveCount(4)
  await expect(rows.last()).toContainText('My film.hu.srt')
  await expect(rows.last().locator('[data-role="file-info"]')).toHaveText('SRT · 2 events · UTF-8')
  await expect(page.locator('.p-toast-message')).toContainText(
    'The file is not a subtitle file that can be added',
  )
})

test('an episode of a group fits, and so does the banner of an encoder that fails', async ({
  page,
}) => {
  await editSeason(page)
  for (const tab of ['Summary', 'Audio', 'Chapters']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tab after the other
    await showTab(page, tab)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tab after the other
    await fitsAtEverySize(page, tab)
  }
  await choosePreset(page, 'h265-nvenc-1080p')
  await showTab(page, 'Video')
  await expect(page.locator('.encoder-banner')).toBeVisible()
  await fitsAtEverySize(page, 'Video with a failing encoder')
})

test('a track is a compact block: its number with its buttons, then the source', async ({
  page,
}) => {
  await openTab(page, 'multitrack.mkv', 'Audio')
  await page.setViewportSize(NARROW)
  const row = page.locator('[data-list="audio"] tbody tr').first()
  const number = await rectOf(row.locator('.track-row__number'))
  const middle = number.y + number.height / 2
  for (const beside of ['[data-select]', '[data-action="remove"]']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one control after the other
    const rect = await rectOf(row.locator(beside))
    expect(Math.abs(rect.y + rect.height / 2 - middle), beside).toBeLessThan(12)
  }
  const source = await rectOf(row.locator('[data-path="audio[0].source_stream"] .p-select'))
  // Below the number there is the field's label, no more.
  expect(source.y - (number.y + number.height)).toBeLessThan(64)
  expect(source.width).toBeGreaterThan(NARROW.width * 0.7)

  // The source's own tracks: the table scrolls, a row's details are read without that.
  await expand(page.locator('[data-section="source-tracks"] .rf-section__toggle'))
  await page.locator('.track-table__toggle').first().click()
  const box = await rectOf(page.locator('.track-table__scroll'))
  const values = page.locator('.track-table__details dd')
  await expect(values.first()).toBeVisible()
  for (const value of await values.all()) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one value after the other
    const rect = await rectOf(value)
    expect(rect.x + rect.width).toBeLessThanOrEqual(box.x + box.width + 1)
  }
})

test('the command takes no height from the video options, and stays open', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Video')
  await openCommand(page)
  const options = page.locator('.video-tab__content')
  const command = page.locator('.command-preview')
  for (const size of [PORTRAIT, ON_ITS_SIDE]) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize(size)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await options.evaluate((node) => {
      node.scrollTop = 0
    })
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    const tab = await rectOf(page.locator('.video-tab'))
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expect.poll(async () => (await rectOf(options)).height).toBeCloseTo(tab.height, 0)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expect(command).not.toBeInViewport()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await command.scrollIntoViewIfNeeded()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expect(command.locator('.command-preview__code')).toBeInViewport()
  }
  // Wide again, it is the drawer below the options.
  await page.setViewportSize(DESKTOP)
  await expect(command).toBeInViewport()
  const drawer = await rectOf(command)
  expect((await rectOf(options)).y + (await rectOf(options)).height).toBeLessThanOrEqual(
    drawer.y + 1,
  )
})

test('an issue and a custom size are read without waste on a narrow phone', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Summary')
  await page.setViewportSize(NARROW)
  const issue = page.locator('.summary-issues .rf-issue').first()
  const icon = await rectOf(issue.locator('.rf-issue__icon'))
  const message = await rectOf(issue.locator('.rf-issue__message'))
  expect(icon.x + icon.width).toBeLessThanOrEqual(message.x)
  expect(icon.y).toBeLessThan(message.y + 12)

  await showTab(page, 'Dimensions')
  await page.locator('[data-control="size-mode"]').click()
  await page.getByRole('option', { name: 'Fit within' }).click()
  await page.locator('[data-control="size-box"]').click()
  await page.getByRole('option').last().click()
  const width = await rectOf(page.locator('[data-input="width"]'))
  const height = await rectOf(page.locator('[data-input="height"]'))
  expect(height.y).toBe(width.y)
})

test('a chapter name has room, and keeps its half typed text when the phone is turned', async ({
  page,
}) => {
  await openTab(page, 'chapters.mkv', 'Chapters', 'output')
  await page.setViewportSize(NARROW)
  const name = page.locator('.chapter-row [data-field="name"]').first()
  const field = await rectOf(name)
  expect(field.x + field.width).toBeLessThanOrEqual(NARROW.width)
  expect(field.width).toBeGreaterThan(160)
  // Half a name survives the turn of the phone, where the row is one line again.
  await name.fill('Half a na')
  await page.setViewportSize(ON_ITS_SIDE)
  await expect(name).toHaveValue('Half a na')
  await expect(name).toBeFocused()
  await name.press('End')
  await page.keyboard.type('me')
  await waitForStore(page, 'editor', 'job.chapters.names.0', 'Half a name')
})
