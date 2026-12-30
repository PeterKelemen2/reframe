import type { Page } from '@playwright/test'

import {
  CROP_DETECTION,
  expand,
  openApp,
  openFile,
  openNaming,
  waitForStore,
} from '../../support/app'
import { showPart } from '../../support/phone'
import { expect } from '../../support/test'
import { editSeason, openSeason, openTab, showTab } from '../steps'
import type { Screen } from '../types'

const PANEL = (tab: string) => `[data-panel="${tab}"]`
// Only one dialog is open on each of these screens.
const DIALOG = '.p-dialog'
const TRACK_METADATA = '[data-metadata="audio[1].metadata"]'

/** Unfolds the metadata block of multitrack.mkv's second audio track. */
async function trackMetadata(page: Page): Promise<void> {
  await openTab(page, 'multitrack.mkv', 'Audio')
  const toggle = page.locator(`${TRACK_METADATA} [data-action="metadata-toggle"]`)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

/** A rule of the season group that E11 breaks: it has no second audio track. */
async function seasonWithError(page: Page): Promise<void> {
  await editSeason(page)
  await showTab(page, 'Audio')
  const row = page.locator('[data-list="audio"] [data-path="audio[1]"]')
  await expand(row.getByRole('combobox', { name: 'Encoder', exact: true }))
  await page.getByRole('option', { name: 'AC-3', exact: true }).click()
}

export const screens: Screen[] = [
  {
    id: 'audio',
    area: 'tracks',
    region: PANEL('audio'),
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Audio')
      await expect(page.locator('[data-list="audio"] .track-row').first()).toBeVisible()
    },
  },
  {
    id: 'subtitles',
    area: 'tracks',
    region: PANEL('subtitles'),
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Subtitles')
      await page.locator('[data-action="add-external"]').click()
      const browser = page.locator('.file-browser-dialog')
      await browser.locator('.file-browser__entry[data-name="text-subs.en.srt"]').click()
      await browser.locator('[data-action="confirm"]').click()
      await expect(browser).toBeHidden()
      await expect(page.locator('[data-list="subtitles"] .track-row')).toHaveCount(4)
    },
  },
  {
    id: 'chapters',
    area: 'tracks',
    region: PANEL('chapters'),
    async setup(page) {
      await openTab(page, 'chapters.mkv', 'Chapters', 'output')
    },
  },
  {
    id: 'tags',
    area: 'tracks',
    region: PANEL('tags'),
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Tags')
    },
  },
  {
    id: 'track-metadata',
    area: 'tracks',
    region: TRACK_METADATA,
    setup: trackMetadata,
  },
  {
    id: 'bulk-edit',
    area: 'tracks',
    region: DIALOG,
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Audio')
      await page.locator('[data-select="all"]').click()
      await page.locator('[data-action="bulk-edit"]').click()
      await expect(page.locator(DIALOG)).toBeVisible()
    },
  },
  {
    id: 'language-picker',
    area: 'tracks',
    region: '.language-picker-dialog',
    async setup(page) {
      await trackMetadata(page)
      await page
        .locator(TRACK_METADATA)
        .getByRole('button', { name: /^Language / })
        .click()
      await expect(page.getByRole('dialog', { name: 'Choose a language' })).toBeVisible()
    },
  },
  {
    id: 'naming-editor',
    area: 'tracks',
    region: '[data-card="output"]',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Summary')
      const output = page.locator('[data-card="output"]')
      await expect(output.getByTestId('naming-result')).toBeVisible()
      await openNaming(output)
      await expand(output.getByRole('button', { name: 'Parsed name' }))
    },
  },
  {
    id: 'range',
    area: 'tracks',
    region: '.range-popover',
    async setup(page) {
      await openApp(page)
      await openFile(page, 'chapters.mkv', 'output')
      await page.locator('.workspace__header [data-field="range"]').click()
      const popover = page.locator('.range-popover')
      await expect(popover).toBeVisible()
      await popover.getByRole('radio', { name: 'Chapters', exact: true }).check()
    },
  },
  {
    id: 'group',
    area: 'tracks',
    // The whole workspace in group mode: the season group of the sources tree, the banner.
    async setup(page) {
      await editSeason(page)
      await page
        .locator('.group-banner [data-field="scope"]')
        .getByRole('button', { name: /^This file only/ })
        .click()
    },
  },
  {
    // The banner's help, open over the group's tabs.
    id: 'group-help',
    area: 'tracks',
    region: '.group-banner',
    async setup(page) {
      await editSeason(page)
      await page.locator('.group-banner [data-action="group-help"]').click()
      await expect(page.getByRole('dialog', { name: 'About group editing' })).toBeVisible()
    },
  },
  {
    // The group row's help, opened from its context menu with the focus in it.
    id: 'sources-group-help',
    area: 'tracks',
    region: '.sources-panel',
    async setup(page) {
      await editSeason(page)
      await showPart(page, 'sources')
      // The pointer, left on a language by the folder dialog, would keep its tooltip showing.
      await page.mouse.move(0, 0)
      await page.getByRole('tree').locator('[data-group="Anime Show S01"]').focus()
      await page.keyboard.press('Shift+F10')
      await expect(page.locator('[data-menu="sources"] [role="menubar"]')).toBeFocused()
      // The help is the menu's last item.
      await page.keyboard.press('End')
      await page.keyboard.press('Enter')
      await expect(page.locator('.rf-help__content')).toBeFocused()
    },
  },
  {
    id: 'matrix',
    // Firefox's hint about the virtual scroller, which moves its rows as it scrolls.
    console: /scroll-linked positioning effect/,
    area: 'tracks',
    region: '.matrix-dialog',
    async setup(page) {
      await seasonWithError(page)
      await page.locator('.group-banner [data-action="check-group"]').click()
      // The rows are drawn as they scroll into view: the last ones may wait below the fold.
      await expect(page.locator('.matrix-dialog .matrix__label').first()).toHaveText('E01')
      // The matrix renders its cells anew for each answer: one still on its way would replace
      // the cells under the checks.
      await waitForStore(page, 'editor', 'resolving', false)
      await expect(page.locator('.matrix-dialog__resolving')).toHaveText('')
    },
  },
  {
    id: 'queue-group',
    area: 'tracks',
    region: '.queue-group-dialog',
    async setup(page) {
      await seasonWithError(page)
      await page.locator('.status-bar__add').click()
      await expect(page.locator('.queue-group-dialog')).toBeVisible({ timeout: CROP_DETECTION })
      // The pointer, left on the add, would keep its tooltip showing.
      await page.mouse.move(0, 0)
      await expect(page.locator('.p-tooltip')).toHaveCount(0)
    },
  },
  {
    // E05 and E11 differ from E01: what their outputs get, and the warning every file has.
    id: 'queue-group-differs',
    area: 'tracks',
    region: '.queue-group-dialog',
    async setup(page) {
      await editSeason(page)
      await page.locator('.status-bar__add').click()
      await expect(page.locator('.queue-group-dialog [data-role="shared"]')).toBeVisible({
        timeout: CROP_DETECTION,
      })
      // The pointer, left on the add, would keep its tooltip showing.
      await page.mouse.move(0, 0)
      await expect(page.locator('.p-tooltip')).toHaveCount(0)
    },
  },
  {
    // The season queued: the add says so, and each episode's row has its mark.
    id: 'season-queued',
    area: 'tracks',
    async setup(page) {
      await editSeason(page)
      await page.locator('.status-bar__add').click()
      // No pointer rests on a control while the crops are detected: its tooltip would show.
      await page.mouse.move(0, 0)
      const queueAll = page
        .locator('.queue-group-dialog')
        .getByRole('button', { name: 'Queue all' })
      await expect(queueAll).toBeFocused({ timeout: CROP_DETECTION })
      await page.keyboard.press('Enter')
      await expect(page.locator('.status-bar__add')).toHaveText('12 queued · Open queue', {
        timeout: CROP_DETECTION,
      })
      await expect(page.locator('.sources-panel [data-state="queued"]')).toHaveCount(12)
      // On a phone the marks are in *Sources*, and the add shows the editor.
      await showPart(page, 'sources')
      await expect(page.locator('.p-tooltip')).toHaveCount(0)
    },
  },
  {
    id: 'defaults',
    area: 'tracks',
    region: '.defaults-dialog',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Audio')
      // The scroll that brings the button into view lands after the click and closes the menu.
      const defaults = page.getByRole('menuitem', { name: 'Defaults…' })
      await expect(async () => {
        await page.locator('[data-list="audio"] [data-action="more"]').click()
        await expect(defaults).toBeVisible({ timeout: 500 })
      }).toPass({ timeout: 30_000 })
      await defaults.click()
      await expect(page.locator('.defaults-dialog')).toBeVisible()
    },
  },
  {
    // The group's rarer actions, opened from the keyboard: the focus is on the menu.
    id: 'group-more',
    area: 'tracks',
    region: '.p-menu-overlay',
    async setup(page) {
      await editSeason(page)
      await page.mouse.move(0, 0)
      await page.locator('.group-banner [data-action="group-more"]').focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.p-menu-overlay [role="menu"]')).toBeFocused()
    },
  },
  {
    // In a group, Reload from preset rules is off and says why under its label.
    id: 'tracks-more-group',
    area: 'tracks',
    region: '.p-menu-overlay',
    async setup(page) {
      await editSeason(page)
      await showTab(page, 'Audio')
      await page.mouse.move(0, 0)
      await page.locator('[data-list="audio"] [data-action="more"]').focus()
      await page.keyboard.press('Enter')
      const reload = page.locator('.p-menu-overlay [role="menuitem"][data-action="reload"]')
      await expect(reload).toContainText('Not available in a group')
    },
  },
  {
    id: 'apply-to-group',
    area: 'tracks',
    region: DIALOG,
    async setup(page) {
      await openSeason(page)
      await page.locator('.group-banner [data-action="group-more"]').click()
      await page.getByRole('menuitem', { name: 'Close group' }).click()
      await page.locator('.group-banner [data-action="apply-to-group"]').click()
      await expect(page.locator(DIALOG)).toBeVisible()
    },
  },
]
