import type { Page } from '@playwright/test'

import { expand, openApp, openFile, waitForStore } from '../support/app'
import { isPhone, showPart } from '../support/phone'
import { expect } from '../support/test'

/** Opens the app and a file of the media root (or of `root`), and shows the editor's `tab`. */
export async function openTab(page: Page, file: string, tab: string, root?: string): Promise<void> {
  await openApp(page)
  await openFile(page, file, root)
  await showTab(page, tab)
}

export async function showTab(page: Page, tab: string): Promise<void> {
  await showPart(page, 'edit')
  const button = page.getByRole('tab', { name: tab, exact: true })
  await button.click()
  await expect(button).toHaveAttribute('aria-selected', 'true')
}

/** Picks a preset in the header's picker and waits until the editor has it. */
export async function choosePreset(page: Page, id: string): Promise<void> {
  await page.locator('.preset-picker__trigger').click()
  await page.locator(`.preset-picker__list [data-preset="${id}"]`).click()
  await waitForStore(page, 'editor', 'presetId', id)
}

/** Unfolds the Video tab's advanced options. */
export async function openAdvanced(page: Page): Promise<void> {
  await expand(page.locator('[data-section="advanced"] .rf-section__toggle'))
}

/** Follows a link of the navigation: the rail, or the phone's bar and its *More* sheet. */
export async function goTo(page: Page, link: string): Promise<void> {
  if (await isPhone(page)) {
    const inBar = page.locator('.nav-bar__items').getByRole('link', { name: link, exact: true })
    if ((await inBar.count()) > 0) {
      await inBar.click()
      return
    }
    await page.locator('.nav-bar [data-action="more"]').click()
    await page.locator('.nav-sheet').getByRole('link', { name: link, exact: true }).click()
    return
  }
  await page.locator('.nav-rail').getByRole('link', { name: link, exact: true }).click()
}

/** Opens the app and the season folder, which opens as its group. */
export async function openSeason(page: Page): Promise<void> {
  await openApp(page)
  await showPart(page, 'sources')
  await page.getByRole('button', { name: 'Open folder…' }).click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('.file-browser__entry[data-name="Anime.Show.S01.BluRay.x264-GRP"]').click()
  await browser.getByRole('button', { name: 'Choose this folder' }).click()
  await expect(browser).toBeHidden()
  // By its class: on a phone the opened folder shows the editor, and the tree is hidden.
  await expect(page.locator('.sources-panel__tree [aria-level="1"]')).toHaveCount(1)
}

/** Opens the season folder, edited as a group. */
export async function editSeason(page: Page): Promise<void> {
  await openSeason(page)
  await expect(page.locator('.group-banner[data-state="group"]')).toBeVisible()
  await expect(page.locator('.preset-picker__trigger')).toBeEnabled()
}
