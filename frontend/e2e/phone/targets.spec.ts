import type { Locator, Page } from '@playwright/test'

import {
  addJobs,
  changeSettings,
  expand,
  openApp,
  openCommand,
  openFile,
  openNaming,
  readQueue,
  waitForStore,
} from '../support/app'
import { openFirstRun, withoutFfmpeg } from '../support/ffmpeg'
import { showPart } from '../support/phone'
import { checkTargets as check } from '../support/targets'
import { expect, test } from '../support/test'
import { Fingers, middle } from '../support/touch'
import { choosePreset, goTo, openAdvanced, openSeason, openTab, showTab } from '../a11y/steps'

// A phone, and a tablet on its side: touch with the desktop's layout.
const PHONE = { width: 360, height: 740 }
const TABLET = { width: 1180, height: 820 }

async function resize(page: Page, size: typeof PHONE, layout: string): Promise<void> {
  await page.setViewportSize(size)
  await expect(page.locator(`html[data-layout="${layout}"]`)).toHaveCount(1)
}

/** The view in the phone's layout and, on a tablet, in the desktop's. */
async function checkBoth(page: Page, where: string, region?: string): Promise<void> {
  await check(page, where, region)
  await resize(page, TABLET, 'desktop')
  await check(page, where, region)
  await resize(page, PHONE, 'phone')
}

async function escape(page: Page, overlay: string): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(page.locator(overlay)).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PHONE)
  // Nothing is measured while it slides or grows into its place.
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test.afterEach(async ({ request }) => {
  await changeSettings(request, [
    { op: 'replace', path: '/appearance/density', value: 'comfortable' },
  ])
})

test('the tabs and the header of a file take a finger', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Summary')
  const output = page.locator('[data-card="output"]')
  await openNaming(output)
  await expand(output.getByRole('button', { name: 'Variables', exact: true }))
  await expand(output.getByRole('button', { name: 'Parsed name' }))
  await checkBoth(page, 'Summary')

  await showTab(page, 'Filters')
  for (const filter of ['denoise', 'colorspace']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one filter after the other
    await page.locator(`[data-filter="${filter}"]`).getByRole('switch').click()
  }
  await checkBoth(page, 'Filters')

  await showTab(page, 'Video')
  await openAdvanced(page)
  await openCommand(page)
  await checkBoth(page, 'Video')

  await showTab(page, 'Audio')
  await page.locator('[data-select="all"]').click()
  const metadata = '[data-metadata="audio[1].metadata"]'
  await expand(page.locator(`${metadata} [data-action="metadata-toggle"]`))
  await checkBoth(page, 'Audio')

  await showTab(page, 'Subtitles')
  await page.locator('[data-action="add-external"]').click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('.file-browser__entry[data-name="text-subs.en.srt"]').click()
  await browser.locator('[data-action="confirm"]').click()
  await expect(browser).toBeHidden()
  await checkBoth(page, 'Subtitles')

  await showTab(page, 'Tags')
  await checkBoth(page, 'Tags')

  await showPart(page, 'preview')
  await expect(page.locator('.preview-panel img[data-field="frame"]')).toBeVisible()
  await checkBoth(page, 'the preview')
  await page
    .locator('.preview-panel [data-field="view-mode"]')
    .getByRole('button', { name: 'Split', exact: true })
    .click()
  await expect(page.locator('.preview-panel .split-compare')).toBeVisible()
  await check(page, 'the split', '.preview-panel')
  await page.locator('[data-action="encode-clip"]').click()
  await expect(page.locator('[data-field="clip-result"]')).toBeVisible({ timeout: 60_000 })
  await checkBoth(page, 'the clip', '.preview-panel')

  await showPart(page, 'sources')
  await checkBoth(page, 'the sources')
})

test('the dialogs and popovers of a file take a finger', async ({ page }) => {
  await openApp(page)
  await check(page, 'the empty workspace')
  await page.keyboard.press('ControlOrMeta+O')
  await page.locator('.file-browser__entry[data-name="multitrack.mkv"]').click()
  await checkBoth(page, 'the file browser', '.file-browser-dialog')
  await escape(page, '.file-browser-dialog')
  await openFile(page, 'letterbox.mkv', 'media')
  await showTab(page, 'Dimensions')
  await expand(page.getByRole('button', { name: 'Advanced', exact: true }))
  await page
    .locator('[data-control="crop-mode"]')
    .getByRole('button', { name: 'Manual', exact: true })
    .click()
  await checkBoth(page, 'Dimensions')
  await showPart(page, 'preview')
  await expect(page.locator('.crop-overlay')).toBeVisible()
  await check(page, 'the crop handles', '.preview-panel')
  await showTab(page, 'Dimensions')
  await page.getByRole('button', { name: 'Check crop' }).click()
  await expect(page.locator('.crop-check [data-frame]').first()).toBeVisible()
  await check(page, 'the crop check', '.crop-check')
  await escape(page, '.crop-check')

  await openFile(page, 'chapters.mkv', 'output')
  await page.locator('.workspace__header [data-field="range"]').click()
  const range = page.locator('.range-popover')
  for (const mode of ['chapters', 'time', 'frames']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one mode after the other
    await range.locator(`[data-range-mode="${mode}"]`).click()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one mode after the other
    await check(page, `the range by ${mode}`, '.range-popover')
  }
  await escape(page, '.range-popover')
  await showTab(page, 'Chapters')
  await checkBoth(page, 'Chapters')

  await openFile(page, 'multitrack.mkv', 'media')
  await page.locator('.preset-picker__trigger').click()
  await expect(page.locator('.preset-picker__list')).toBeVisible()
  await check(page, 'the preset list', '.preset-picker__popover')
  await escape(page, '.preset-picker__popover')
  await page.locator('.preset-picker__actions').click()
  await check(page, 'the preset’s menu', '.preset-picker__menu')
  await page.getByRole('menuitem', { name: 'Save as new preset…' }).click()
  await check(page, 'Save as new preset', '.preset-name-dialog')
  await escape(page, '.preset-name-dialog')

  await showTab(page, 'Audio')
  await page.locator('[data-select="all"]').click()
  await page.locator('[data-action="bulk-edit"]').click()
  await page.locator('.bulk-edit').getByRole('checkbox', { name: 'Set the language' }).click()
  await check(page, 'the bulk edit', '.bulk-edit')
  await page.locator('.bulk-edit .language-picker__trigger').click()
  await check(page, 'the language picker', '.language-picker-dialog')
  await escape(page, '.language-picker-dialog')
  await escape(page, '.bulk-edit')
  const defaults = page.getByRole('menuitem', { name: 'Defaults…' })
  // The scroll that brings the button into view lands after the tap and closes the menu.
  await expect(async () => {
    await page.locator('[data-list="audio"] [data-action="more"]').click()
    await expect(defaults).toBeVisible({ timeout: 500 })
  }).toPass()
  await check(page, 'the list’s menu', '.p-menu-overlay')
  await defaults.click()
  const dialog = page.locator('.defaults-dialog')
  await expect(dialog.locator('.defaults-preview__table').first()).toBeVisible()
  await dialog.locator('[data-action="expand"]').first().click()
  await checkBoth(page, 'the defaults', '.defaults-dialog')
  await escape(page, '.defaults-dialog')

  await choosePreset(page, 'h265-nvenc-1080p')
  await page.locator('.validation-summary').click()
  await expect(page.locator('.validation-summary__list .rf-issue').first()).toBeVisible()
  await check(page, 'the issues', '.p-popover')
})

test('a season takes a finger', async ({ page }) => {
  await openSeason(page)
  await showPart(page, 'sources')
  await checkBoth(page, 'the season’s sources')
  await page.locator('.sources-panel__group-menu').first().click()
  await check(page, 'the group’s menu', '.p-contextmenu, .p-menu-overlay')
  await page.keyboard.press('Escape')

  await showTab(page, 'Audio')
  // For one file its tracks are the group's to add and move: a tap on a greyed-out button says so.
  const scope = page.locator('.group-banner [data-field="scope"]')
  await scope.getByRole('button', { name: /^This file only/ }).tap()
  for (const action of ['[data-move="down"]', '[data-action="add"]']) {
    const button = page.locator(`[data-list="audio"] ${action}`).first()
    // A forced tap does not wait for the buttons to move down, below the note that comes with it.
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tooltip after the other
    await expect(button).toBeDisabled()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tooltip after the other
    await button.tap({ force: true })
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tooltip after the other
    await expect(page.locator('.p-tooltip-text')).toContainText('group')
  }
  await scope.getByRole('button', { name: /^Group/ }).tap()
  const row = page.locator('[data-list="audio"] [data-path="audio[1]"]')
  await expand(row.getByRole('combobox', { name: 'Encoder', exact: true }))
  await page.getByRole('option', { name: 'AC-3', exact: true }).click()
  await checkBoth(page, 'the group’s audio')
  await page.locator('.group-banner [data-action="group-help"]').click()
  await check(page, 'the group’s help', '.p-popover')
  await page.keyboard.press('Escape')

  await page.locator('.group-banner [data-action="check-group"]').click()
  await expect(page.locator('.matrix-dialog .matrix__label').first()).toHaveText('E01')
  await waitForStore(page, 'editor', 'resolving', false)
  await checkBoth(page, 'the matrix', '.matrix-dialog')
  await page.locator('.matrix-dialog .matrix__cell').first().click()
  await check(page, 'the track picker', '.matrix-popover')
  await page.keyboard.press('Escape')
  await escape(page, '.matrix-dialog')

  await page.locator('.status-bar__add').click()
  await expect(page.locator('.queue-group-dialog')).toBeVisible({ timeout: 120_000 })
  await check(page, 'Queue the group', '.queue-group-dialog')
  await escape(page, '.queue-group-dialog')

  await page.locator('.group-banner [data-action="group-more"]').click()
  await check(page, 'the banner’s menu', '.p-menu-overlay')
  await page.getByRole('menuitem', { name: 'Close group' }).click()
  await page.locator('.scope-change [data-choice="group"]').click()
  await expect(page.locator('.p-dialog-mask')).toHaveCount(0)
  await checkBoth(page, 'one episode of the group')
  await page.locator('.group-banner [data-action="apply-to-group"]').click()
  await check(page, 'Apply to group', '.apply-to-group')
  await escape(page, '.apply-to-group')
  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).click()
  await page.locator('.status-bar__add').click()
  await check(page, 'the changes to one file', '[role="alertdialog"]')
})

test('the queue and the other views take a finger', async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await choosePreset(page, 'h264-mkv-1080p')
  await page.locator('.status-bar__add').click()
  await expect(page.locator('.p-toast-message')).not.toHaveCount(0)
  await check(page, 'the toast', '.p-toast')
  const waiting = (await readQueue(page.request)).jobs.find((job) => job.state === 'waiting')!
  await addJobs(page.request, [waiting.settings])
  await goTo(page, 'Queue')
  await page.locator('.queue-controls [data-action="start"]').click()
  await expect(page.locator('[data-job][data-state="done"]')).toHaveCount(1, { timeout: 60_000 })
  await checkBoth(page, 'the queue')
  await page.locator('[data-job] [data-action="more"]').first().click()
  await check(page, 'the job’s menu', '.job-menu__list')
  await page.keyboard.press('Escape')
  await page.locator('[data-job][data-state="failed"] [data-action="log"]').click()
  await expect(page.locator('[data-component="job-log"]')).toBeVisible()
  await check(page, 'the job log', '[data-component="job-log"]')
  await escape(page, '[data-component="job-log"]')

  await goTo(page, 'Activity')
  await expect(page.locator('.nav-sheet')).toHaveCount(0)
  await checkBoth(page, 'Activity')
  await goTo(page, 'Presets')
  await expect(page.locator('.nav-sheet')).toHaveCount(0)
  await page.locator('[role="treeitem"][data-preset="h264-mkv-1080p"]').click()
  await checkBoth(page, 'Presets')
  await goTo(page, 'Settings')
  await expect(page.locator('.nav-sheet')).toHaveCount(0)
  await expect(page.locator('[data-section-link="tools"]')).toBeVisible()
  await checkBoth(page, 'Settings')

  await page.locator('.nav-bar [data-action="more"]').click()
  await check(page, 'the More sheet', '.nav-sheet')
  await page.locator('.nav-sheet [data-action="help"]').click()
  const help = page.locator('.help-panel')
  await expect(help.locator('.help-panel__article')).toBeVisible()
  await checkBoth(page, 'Help', '.help-panel')
  await help.getByRole('searchbox').fill('internet')
  await expect(help.locator('.help-panel__result').first()).toBeVisible()
  await check(page, 'the Help search', '.help-panel')
  await help.locator('[data-action="pages"]').click()
  await check(page, 'the Help pages', '.help-panel')
})

test('what a pointer reads by resting on it, a finger reads too', async ({ page }) => {
  await openApp(page)
  await goTo(page, 'Presets')
  await page.locator('[role="treeitem"][data-preset="h264-mkv-1080p"]').tap()
  // Only a preset of your own has Update, greyed out while no job is open.
  await page.locator('.preset-details__duplicate').tap()
  await expect(page.locator('.preset-details__update-note')).toBeVisible()
  await goTo(page, 'Workspace')

  await openFile(page, 'multitrack.mkv')
  await showPart(page, 'sources')
  await page.locator('[data-action="source-menu"]').first().tap()
  await expect(page.locator('.sources-menu__path')).toContainText('/multitrack.mkv')
  await page.keyboard.press('Escape')

  // The scan and subtitle file buttons run on a tap: their tooltips are text too.
  await showPart(page, 'edit')
  await showTab(page, 'Audio')
  await expand(page.locator('[data-panel="audio"]').getByRole('button', { name: /^Source tracks/ }))
  await expect(page.locator('[data-panel="audio"] .track-table__help')).toContainText('bitrate')
  await showTab(page, 'Subtitles')
  const external = page.locator('[data-list="subtitles"] .output-tracks__external-help')
  await expect(external).toContainText(['PGS', 'from this device'])
  await expect(external.first()).toBeVisible()
  await expect(external.last()).toBeVisible()

  await resize(page, TABLET, 'desktop')
  const path = page.locator('.status-bar [data-field="output-path"]')
  await path.tap()
  await expect(page.locator('.p-tooltip-text')).toHaveText((await path.textContent())!.trim())
  await resize(page, PHONE, 'phone')

  await page.locator('.status-bar__add').click()
  await goTo(page, 'Queue')
  // The card shows the output's name; the folder it goes to is in the tooltip.
  await page.locator('[data-job] [data-field="output"]').first().tap()
  await expect(page.locator('.p-tooltip-text')).toContainText('/multitrack')
})

test('the screens before the app take a finger', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.login-screen')).toBeVisible()
  await checkBoth(page, 'the sign-in')
  await withoutFfmpeg(page)
  // From here the token in the address fragment alone would not load the page anew.
  await page.goto('about:blank')
  await openFirstRun(page)
  await checkBoth(page, 'the first run')
})

const tint = (target: Locator) => target.locator(':scope > .rf-press')

test('a pressed control has a tint of its own, and the browser flashes nothing', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await showPart(page, 'sources')
  const row = page.locator('.sources-panel__source')
  const menu = row.locator('[data-action="source-menu"]')
  const add = page.locator('.status-bar__add')
  await expect(add).toBeEnabled()
  await expect(menu).toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)')
  const fingers = await Fingers.on(page)

  // Held, the tint waits at its full strength; let go, it fades and leaves nothing behind.
  await fingers.press(await middle(add))
  await expect(tint(add)).toHaveCSS('opacity', '1')
  await page.waitForTimeout(600)
  await expect(tint(add)).toHaveCSS('opacity', '1')
  // Off the button, so that nothing is added.
  await fingers.cancel()
  await expect(page.locator('.rf-press, [data-pressed]')).toHaveCount(0)

  await fingers.press(await middle(row.locator('.source-item__title').first()))
  await expect(tint(row)).toHaveCount(1)
  await fingers.lift()
  await expect(tint(row)).toHaveCount(0)

  // Only the button in the row.
  await showPart(page, 'sources')
  await fingers.press(await middle(menu))
  await expect(tint(menu)).toHaveCount(1)
  await expect(tint(row)).toHaveCount(0)
  await fingers.lift()
  await expect(page.locator('.rf-press')).toHaveCount(0)
})
