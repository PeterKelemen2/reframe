import type { Locator, Page } from '@playwright/test'

import { CROP_DETECTION, expand, openApp, openFile, readQueue } from '../support/app'
import { expectNoSidewaysScroll } from '../support/phone'
import { expect, test } from '../support/test'
import { choosePreset, goTo, openSeason, showTab } from '../a11y/steps'

// The narrowest width of WCAG 1.4.10, a common phone, and a phone on its side.
const SIZES = [
  { width: 320, height: 640 },
  { width: 360, height: 740 },
  { width: 780, height: 360 },
]
const TOUCH = 44

async function expectOnScreen(page: Page, overlay: Locator, where: string): Promise<void> {
  const screen = page.viewportSize()!
  await expect
    .poll(
      async () => {
        const box = await overlay.boundingBox()
        if (box === null) return 'not shown'
        const inside =
          box.x >= -0.5 &&
          box.y >= -0.5 &&
          box.x + box.width <= screen.width + 0.5 &&
          box.y + box.height <= screen.height + 0.5
        return inside ? 'inside' : JSON.stringify(box)
      },
      { message: `${where}: cut off` },
    )
    .toBe('inside')
}

/** Nothing of the open overlay is wider than the screen; the view behind it has its own checks. */
async function expectOverlayNarrow(page: Page, where: string): Promise<void> {
  const app = page.locator('#app')
  await app.evaluate((e) => Reflect.set(Reflect.get(e, 'style') as object, 'visibility', 'hidden'))
  await expectNoSidewaysScroll(page, where)
  await app.evaluate((e) => Reflect.set(Reflect.get(e, 'style') as object, 'visibility', ''))
}

/** Scrolls to the control, and checks that a finger can hit it. */
async function expectReachable(control: Locator): Promise<void> {
  // `scrollIntoViewIfNeeded` leaves a control that is cut by a pixel or two where it is.
  await control.evaluate((e) => Reflect.get(e, 'scrollIntoView').call(e, { block: 'center' }))
  // Not 1: a row at the end of a scrolled list can be a fraction of a pixel short.
  await expect(control).toBeInViewport({ ratio: 0.98 })
  await control.tap({ trial: true })
}

async function expectFingerSize(control: Locator): Promise<void> {
  const box = (await control.boundingBox())!
  expect(box.width).toBeGreaterThanOrEqual(TOUCH - 0.5)
  expect(box.height).toBeGreaterThanOrEqual(TOUCH - 0.5)
}

/**
 * The overlay at each size: inside the screen, nothing wider than it, its controls in reach.
 * `open` opens it anew at each size, for a popover that may close when the size changes.
 */
async function expectFits(
  page: Page,
  name: string,
  overlay: Locator,
  controls: Locator[],
  open?: () => Promise<void>,
): Promise<void> {
  for (const size of SIZES) {
    const where = `${name} at ${size.width}×${size.height}`
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize(size)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await open?.()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expectOnScreen(page, overlay, where)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expectOverlayNarrow(page, where)
    for (const control of controls) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one control after the other
      await expectReachable(control)
    }
    if (open !== undefined) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await page.keyboard.press('Escape')
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await expect(overlay).toHaveCount(0)
    }
  }
  await page.setViewportSize(SIZES[1]!)
}

/** An opener for `expectFits`: a tap on a button partly out of view scrolls first, which closes. */
function openedBy(button: Locator, overlay: Locator): () => Promise<void> {
  return () =>
    expect(async () => {
      await button.scrollIntoViewIfNeeded()
      await button.tap()
      await expect(overlay).toBeVisible({ timeout: 1000 })
    }).toPass()
}

/** Opens a file in the app that is open already, upright. */
async function withFile(page: Page, tab?: string, file = 'multitrack.mkv'): Promise<void> {
  await page.setViewportSize(SIZES[1]!)
  await openFile(page, file)
  if (tab !== undefined) await showTab(page, tab)
}

const closeOf = (dialog: Locator): Locator => dialog.getByRole('button', { name: 'Close' }).first()

async function escape(page: Page, overlay: Locator): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(overlay).toHaveCount(0)
}

test('the big dialogs take the whole screen, and their buttons stay in reach', async ({ page }) => {
  await page.setViewportSize(SIZES[1]!)
  await openApp(page)
  await page.keyboard.press('ControlOrMeta+O')
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('.file-browser__entry[data-name="multitrack.mkv"]').tap()
  await expectFits(page, 'the file browser', browser, [
    closeOf(browser),
    browser.locator('.file-browser__entry[data-name="multitrack.mkv"]'),
    browser.locator('[data-action="confirm"]'),
  ])
  await expect.poll(async () => (await browser.boundingBox())?.width).toBe(360)
  await expectFingerSize(closeOf(browser))
  await expectFingerSize(browser.locator('[data-action="confirm"]'))
  await expectFingerSize(browser.locator('.file-browser__entry').first())
  await escape(page, browser)

  await withFile(page, 'Audio')
  await page.locator('[data-select="all"]').tap()
  await page.locator('[data-action="bulk-edit"]').tap()
  const bulk = page.locator('.bulk-edit')
  // With a change to make, *Apply* is enabled and can be tried.
  await bulk.getByRole('checkbox', { name: 'Set the language' }).tap()
  await expectFits(page, 'Edit 3 tracks', bulk, [
    closeOf(bulk),
    bulk.locator('[data-flag]').last().getByRole('button', { name: 'Off' }),
    bulk.locator('[data-action="bulk-cancel"]'),
    bulk.locator('[data-action="bulk-apply"]'),
  ])
  await expectFingerSize(bulk.locator('[data-action="bulk-cancel"]'))
  await bulk.locator('.language-picker__trigger').tap()
  const picker = page.locator('.language-picker-dialog')
  await expectFits(page, 'the language picker', picker, [
    closeOf(picker),
    picker.getByRole('combobox'),
    picker.getByRole('option').last(),
  ])
  await escape(page, picker)
  await escape(page, bulk)

  const item = page.getByRole('menuitem', { name: 'Defaults…' })
  // The scroll that brings the button into view lands after the tap and closes the menu.
  await expect(async () => {
    await page.locator('[data-list="audio"] [data-action="more"]').tap()
    await expect(item).toBeVisible({ timeout: 500 })
  }).toPass()
  await item.tap()
  const defaults = page.locator('.defaults-dialog')
  await expect(defaults.locator('.defaults-preview__table').first()).toBeVisible()
  await expectFits(page, 'the defaults', defaults, [
    closeOf(defaults),
    defaults.locator('[data-action="expand"]').first(),
    defaults.locator('[data-action="cancel"]'),
    defaults.locator('[data-action="apply"]'),
  ])
  // A rule's other fields keep to the width that shows, inside the table that scrolls.
  await page.setViewportSize(SIZES[0]!)
  await defaults.locator('[data-action="expand"]').first().tap()
  const extras = defaults.locator('.rule-extras').first()
  await expect.poll(async () => (await extras.boundingBox())?.width).toBeLessThan(320)
  await escape(page, defaults)

  await withFile(page, 'Dimensions', 'letterbox.mkv')
  await page.getByRole('button', { name: 'Check crop' }).tap()
  const crop = page.locator('.crop-check')
  await expectFits(page, 'the crop check', crop, [
    closeOf(crop),
    crop.locator('[data-frame]').last(),
  ])
})

test('the header’s popovers and menus stay on the screen when the phone is turned', async ({
  page,
}) => {
  await page.setViewportSize(SIZES[1]!)
  await openApp(page)
  await withFile(page)
  await page.locator('.preset-picker__trigger').tap()
  const picker = page.locator('.preset-picker__popover')
  await expectFits(page, 'the preset list', picker, [picker.getByRole('searchbox')])
  await expectFingerSize(picker.locator('.p-listbox-option').first())
  await escape(page, picker)

  await page.locator('.preset-picker__actions').tap()
  const menu = page.locator('.preset-picker__menu')
  await expectFits(page, 'the preset’s menu', menu, [menu.getByRole('menuitem').last()])
  await expectFingerSize(menu.locator('.p-menu-item-link').first())
  await menu.getByRole('menuitem', { name: 'Save as new preset…' }).tap()
  const name = page.locator('.preset-name-dialog')
  await name.locator('.preset-name-dialog__name').fill('A phone preset')
  await expectFits(page, 'Save as new preset', name, [
    closeOf(name),
    name.locator('.preset-name-dialog__submit'),
  ])
  await escape(page, name)

  await page.locator('.workspace__header [data-field="range"]').tap()
  const range = page.locator('.range-popover')
  await range.locator('[data-range-mode="time"]').tap()
  const start = range.locator('.range-popover__time').first()
  await expectFits(page, 'the range', range, [start, range.locator('.range-popover__time').last()])
  for (const size of SIZES) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize(size)
    // The sheet stays clear of the edge, and the whole timecode shows.
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expect.poll(async () => (await range.boundingBox())?.y).toBeGreaterThanOrEqual(4)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    expect(await start.evaluate((e) => Number(Reflect.get(e, 'scrollWidth')))).toBeLessThanOrEqual(
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await start.evaluate((e) => Number(Reflect.get(e, 'clientWidth'))),
    )
  }
  await escape(page, range)

  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).tap()
  await page.locator('.preset-picker__modified').tap()
  const changes = page.locator('.preset-picker__popover')
  await expectFits(page, 'the preset’s changes', changes, [changes.locator('.preset-picker__open')])
  await escape(page, changes)

  await choosePreset(page, 'h265-nvenc-1080p')
  await page.locator('.validation-summary').tap()
  const issues = page.locator('.p-popover', { has: page.locator('.validation-summary__list') })
  await expect(issues.locator('.rf-issue').first()).toBeVisible()
  await expectFits(page, 'the issues', issues, [issues.locator('button').last()])
})

test('a season’s dialogs fit, and the matrix scrolls in its own box', async ({ page }) => {
  await page.setViewportSize(SIZES[1]!)
  await openSeason(page)
  await showTab(page, 'Audio')
  const banner = page.locator('.group-banner')
  // An edit turns the group's defaults into rules, whose tracks can be picked per file. E11
  // has no second track, so this one breaks there.
  const row = page.locator('[data-list="audio"] [data-path="audio[1]"]')
  await expand(row.getByRole('combobox', { name: 'Encoder', exact: true }))
  await page.getByRole('option', { name: 'AC-3', exact: true }).tap()
  await showTab(page, 'Summary')

  await page.getByRole('button', { name: 'More ways to add to the queue' }).tap()
  const addMenu = page.locator('.status-bar__menu')
  await expectFits(page, 'the add’s menu', addMenu, [addMenu.getByRole('menuitem').last()])
  await escape(page, addMenu)

  await page.locator('.status-bar__add').tap()
  const question = page.locator('.queue-group-dialog')
  await expect(question).toBeVisible({ timeout: CROP_DETECTION })
  await expectFits(page, 'Queue the group', question, [
    closeOf(question),
    question.locator('[data-role="cancel"]'),
    question.locator('[data-role="valid"]'),
  ])
  await escape(page, question)

  await banner.locator('[data-action="check-group"]').tap()
  const matrix = page.locator('.matrix-dialog')
  await expect(matrix.locator('.matrix__label').first()).toHaveText('E01')
  const first = matrix.locator('.matrix__file').first()
  await expectFits(page, 'the matrix', matrix, [
    closeOf(matrix),
    first,
    matrix.locator('[data-action="queue"]'),
  ])
  await page.setViewportSize(SIZES[0]!)
  const box = matrix.locator('.p-virtualscroller')
  await box.evaluate((e) => Reflect.set(e, 'scrollLeft', 10_000))
  // The file's column stays at the box's left edge while the tracks scroll past it.
  await expect.poll(async () => (await first.boundingBox())?.x).toBeGreaterThanOrEqual(0)
  await expectReachable(first)
  const fields = page.locator('.matrix-popover')
  await expectFits(
    page,
    'the name fields',
    fields,
    [fields.locator('input').last()],
    openedBy(matrix.locator('.matrix__edit').first(), fields),
  )
  await expectFits(
    page,
    'the track picker',
    fields,
    [fields.locator('[data-stream="none"]')],
    openedBy(matrix.locator('.matrix__cell').first(), fields),
  )
  await escape(page, matrix)

  await banner.locator('[data-action="group-more"]').tap()
  await page.getByRole('menuitem', { name: 'Close group' }).tap()
  // The edit above asks where it goes first.
  await page.locator('.scope-change [data-choice="group"]').tap()
  await banner.locator('[data-action="apply-to-group"]').tap()
  const apply = page.locator('.apply-to-group')
  await apply.getByRole('checkbox', { name: 'Video' }).tap()
  await expectFits(page, 'Apply to group', apply, [
    closeOf(apply),
    apply.locator('[data-action="apply-cancel"]'),
    apply.locator('[data-action="apply"]'),
  ])
  await escape(page, apply)

  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).tap()
  await page.locator('.status-bar__add').tap()
  const guard = page.getByRole('alertdialog')
  await expectFits(page, 'the changes to one file', guard, [
    guard.locator('[data-action="changes-apply"]'),
    guard.locator('[data-action="changes-cancel"]'),
  ])
})

test('a season’s choices about where edits go fit', async ({ page }) => {
  await page.setViewportSize(SIZES[1]!)
  await openSeason(page)
  await showTab(page, 'Video')
  await page
    .locator('[data-path="video.rate_control"]')
    .getByRole('button', { name: 'Average bitrate' })
    .tap()
  await expect(page.locator('.preset-picker__modified')).toBeVisible()
  await page
    .locator('.group-banner [data-field="scope"]')
    .getByRole('button', { name: /^This file only/ })
    .tap()
  const scope = page.locator('.scope-change')
  await expectFits(page, 'Your changes', scope, [
    closeOf(scope),
    scope.locator('[data-choice="cancel"]'),
    scope.locator('[data-choice="file"]'),
    scope.locator('[data-choice="group"]'),
  ])
})

test('the queue’s and the presets’ questions keep clear of the edges', async ({ page }) => {
  await page.setViewportSize(SIZES[1]!)
  await openApp(page)
  await withFile(page)
  await page.locator('.status-bar__add').tap()
  await expect.poll(async () => (await readQueue(page.request)).jobs.length).toBeGreaterThan(0)
  await goTo(page, 'Queue')
  const jobMenu = page.locator('.job-menu__list')
  await expectFits(
    page,
    'the job’s menu',
    jobMenu,
    [jobMenu.getByRole('menuitem').last()],
    openedBy(page.locator('[data-job] [data-action="more"]').first(), jobMenu),
  )

  await page.locator('.queue-controls [data-action="cancel-all"]').tap()
  const ask = page.locator('.p-confirmdialog')
  await expectFits(page, 'Cancel all', ask, [
    ask.locator('.p-confirmdialog-reject-button'),
    ask.locator('.p-confirmdialog-accept-button'),
  ])
  const box = (await ask.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(8)
  expect(box.x + box.width).toBeLessThanOrEqual(360 - 8)
  await expectFingerSize(ask.locator('.p-confirmdialog-accept-button'))
  await ask.locator('.p-confirmdialog-reject-button').tap()

  await goTo(page, 'Presets')
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.locator('.preset-import__button').tap(),
  ])
  await chooser.setFiles({
    name: 'a-very-long-preset-export-file-name-of-the-whole-season-2026.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{}'),
  })
  const report = page.locator('.preset-import')
  await expectFits(page, 'Import', report, [report.locator('.preset-import__close')])
})

test('Help covers the whole screen, the bar too, upright and on its side', async ({ page }) => {
  await page.setViewportSize(SIZES[1]!)
  await openApp(page)
  await page.locator('.nav-bar [data-action="more"]').tap()
  await page.locator('.nav-sheet [data-action="help"]').tap()
  const help = page.locator('.help-panel')
  const article = help.locator('.help-panel__article')
  await expect(article).toBeVisible()
  const close = closeOf(help)

  for (const size of SIZES) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize(size)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expect
      .poll(async () => help.boundingBox())
      .toEqual({ x: 0, y: 0, width: size.width, height: size.height })
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await article.evaluate((e) => Reflect.set(e, 'scrollTop', 10_000))
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expectReachable(close)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expectFingerSize(close)
    // The X is in the top right corner.
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    const x = (await close.boundingBox())!
    expect(x.y).toBeLessThan(32)
    expect(size.width - x.x - x.width).toBeLessThan(32)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await expectNoSidewaysScroll(page, `Help at ${size.width}×${size.height}`)
  }

  await page.setViewportSize(SIZES[0]!)
  await help.getByRole('searchbox').fill('internet')
  await expectReachable(help.locator('.help-panel__result').first())
  await help.locator('.help-panel__result').first().tap()
  await expectReachable(help.locator('[data-action="back"]'))
  await help.locator('[data-action="pages"]').tap()
  // The page with the widest tables.
  await help.locator('.help-panel__page[data-page="settings"]').tap()
  await expect(article.locator('table').first()).toBeVisible()
  await expectNoSidewaysScroll(page, 'a page with tables')
  await close.tap()
  await expect(help).toHaveCount(0)
})
