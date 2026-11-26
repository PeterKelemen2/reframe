import type { Locator, Page } from '@playwright/test'

import { CROP_DETECTION, openApp } from './support/app'
import { expect, test } from './support/test'

const FOLDER = 'Anime.Show.S01.BluRay.x264-GRP'
const GROUP = 'Anime Show S01'

async function openSeason(page: Page): Promise<void> {
  await openApp(page)
  await page.getByRole('button', { name: 'Open folder…' }).click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator(`.file-browser__entry[data-name="${FOLDER}"]`).click()
  await browser.getByRole('button', { name: 'Choose this folder' }).click()
  await expect(browser).toBeHidden()
}

/** The Video tab's rate control: its two modes, and the field around them. */
async function rateControl(page: Page): Promise<Locator> {
  await page.getByRole('tab', { name: 'Video', exact: true }).click()
  return page.locator('[data-path="video.rate_control"]')
}

const pressed = (scope: Locator, name: string | RegExp) =>
  expect(scope.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true')

test('a season opens as its group; a change of where edits go asks, and Undo takes it back', async ({
  page,
}) => {
  await openSeason(page)
  const banner = page.locator('.group-banner[data-state="group"]')
  await expect(banner.locator('[data-field="title"]')).toHaveText(
    `Editing group “${GROUP}” (12 files) — showing E01`,
  )
  const scope = banner.locator('[data-field="scope"]')
  await pressed(scope, 'Group')
  const undo = page.locator('.workspace__header [data-action="undo"]')
  await expect(undo).toBeDisabled()

  const rate = await rateControl(page)
  await rate.getByRole('button', { name: 'Average bitrate' }).click()
  const modified = page.locator('.preset-picker__modified')
  await expect(modified).toBeVisible()
  await expect(undo).toBeEnabled()

  const dialog = page.getByRole('dialog', { name: 'Your changes to E01' })
  const toFile = () => scope.getByRole('button', { name: /^This file only/ }).click()

  // Cancel: nothing changes.
  await toFile()
  await expect(dialog).toContainText('Your changes went to every file of the group.')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await pressed(scope, 'Group')
  await pressed(rate, 'Average bitrate')

  // Keep for E01 only: the edit leaves the group and becomes E01's override.
  await toFile()
  await dialog.getByRole('button', { name: 'Keep for E01 only' }).click()
  await expect(dialog).toBeHidden()
  await pressed(scope, /^This file only/)
  await pressed(rate, 'Average bitrate')
  await expect(rate.locator('.rf-field__override-button')).toBeVisible()

  // The mode shows on the banner and under the tabs, on every tab, and is announced.
  const fileOnly = page.locator('[data-state="file-only"]')
  const announced = page.locator('[data-field="scope-announcement"]')
  await expect(banner).toHaveAttribute('data-scope', 'file')
  await expect(fileOnly).toHaveText(
    "Editing E01 only. The other 11 files keep the group's settings.",
  )
  await expect(announced).toHaveText('Edits now change E01 only.')
  await page.getByRole('tab', { name: 'Audio', exact: true }).click()
  await expect(fileOnly).toBeVisible()
  await rateControl(page)

  // Undo: the group's scope, with the edit in the group again.
  await undo.click()
  await pressed(scope, 'Group')
  await pressed(rate, 'Average bitrate')
  await expect(rate.locator('.rf-field__override-button')).toHaveCount(0)
  await expect(banner).toHaveAttribute('data-scope', 'group')
  await expect(fileOnly).toBeHidden()
  await expect(announced).toHaveText('Edits now change every file of the group.')

  // Apply to the group: the edit stays the group's, E01 has no override.
  await toFile()
  await dialog.getByRole('button', { name: 'Apply to the group' }).click()
  await pressed(scope, /^This file only/)
  await pressed(rate, 'Average bitrate')
  await expect(rate.locator('.rf-field__override-button')).toHaveCount(0)
  await page.keyboard.press('ControlOrMeta+Z')
  await pressed(scope, 'Group')

  // Discard: the group goes back to constant quality; Ctrl+Z brings the edit back.
  await toFile()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await pressed(scope, /^This file only/)
  await pressed(rate, 'Constant quality')
  await expect(modified).toBeHidden()
  await page.keyboard.press('ControlOrMeta+Z')
  await pressed(scope, 'Group')
  await pressed(rate, 'Average bitrate')
  await expect(modified).toBeVisible()
})

test('an episode open alone keeps its edits through Edit group and Queue without them', async ({
  page,
}) => {
  await openSeason(page)
  await page.locator('.group-banner [data-action="close-group"]').click()
  const slim = page.locator('.group-banner[data-state="member"]')
  await expect(slim).toContainText(`Editing this file alone, not group “${GROUP}”`)

  const rate = await rateControl(page)
  await rate.getByRole('button', { name: 'Average bitrate' }).click()
  const modified = page.locator('.preset-picker__modified')
  await expect(modified).toBeVisible()

  // Queue without them: the group's settings are queued, the editor keeps the edit.
  const statusBar = page.locator('.status-bar')
  await statusBar.getByRole('button', { name: 'Add 12 episodes to queue' }).click()
  await page.locator('[data-action="changes-queue"]').click()
  // E05 and E11 differ from E01: queued all the same.
  const differ = page.getByRole('dialog', { name: 'Episodes differ from E01' })
  await differ.getByRole('button', { name: 'Queue all' }).click({ timeout: CROP_DETECTION })
  await expect(page.getByText('12 episodes queued')).toBeVisible({ timeout: CROP_DETECTION })
  await expect(slim).toBeVisible()
  await pressed(rate, 'Average bitrate')
  await expect(modified).toBeVisible()

  // Edit group asks; Keep for E01 only makes the edit E01's own.
  const group = page.getByRole('tree').locator(`[data-group="${GROUP}"]`)
  await group.getByRole('button', { name: 'Edit group' }).click()
  const dialog = page.getByRole('dialog', { name: 'Your changes to E01' })
  await expect(dialog).toContainText('You changed E01 while it was open on its own.')
  await dialog.getByRole('button', { name: 'Keep for E01 only' }).click()
  const banner = page.locator('.group-banner[data-state="group"]')
  await expect(banner).toBeVisible()
  await pressed(rate, 'Constant quality')
  await banner
    .locator('[data-field="scope"]')
    .getByRole('button', { name: /^This file only/ })
    .click()
  await expect(dialog).toBeHidden()
  await pressed(rate, 'Average bitrate')

  // Undo twice: the group's scope, then the episode alone with its edit.
  const undo = page.locator('.workspace__header [data-action="undo"]')
  await undo.click()
  await undo.click()
  await expect(slim).toBeVisible()
  await pressed(rate, 'Average bitrate')
  await expect(modified).toBeVisible()
  await page.locator('.workspace__header [data-action="redo"]').click()
  await expect(banner).toBeVisible()
})
