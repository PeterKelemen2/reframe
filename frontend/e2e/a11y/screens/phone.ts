import type { Page } from '@playwright/test'

import { openApp, openFile } from '../../support/app'
import { FakeApp } from '../../support/bridge'
import { showPart } from '../../support/phone'
import { LISTED, listPhones, PUBLIC_KEY } from '../../support/phones'
import { showStates } from '../../support/queueStates'
import { expect } from '../../support/test'
import { goTo, openSeason, openTab } from '../steps'
import type { Screen } from '../types'

// What only the phone layout has. Help over the whole screen is the `help` and `help-search`
// screens themselves there.

const card = (page: Page, state: string) => page.locator(`.queue-cards [data-job="${state}"]`)

/** From the keyboard: the focus is on the menu's list. */
async function openJobMenu(page: Page): Promise<void> {
  await card(page, 'waiting').locator('[data-action="more"]').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.job-menu__list [role="menu"]')).toBeFocused()
}

export const screens: Screen[] = [
  {
    id: 'nav-more',
    area: 'shell',
    layout: 'phone',
    region: '.nav-sheet',
    async setup(page) {
      await openApp(page)
      await page.locator('.nav-bar [data-action="more"]').tap()
      await expect(page.locator('.nav-sheet')).toBeVisible()
    },
  },
  {
    id: 'filter-help',
    area: 'picture',
    layout: 'phone',
    region: '.filter-help-panel',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Filters')
      await page.locator('[data-filter="denoise"] [data-action="filter-help"]').tap()
      await expect(page.locator('.filter-help-panel [data-help="denoise"]')).toBeVisible()
    },
  },
  {
    // In the Android app, with the notifications on: the switch, the way and this phone.
    id: 'settings-notifications-app',
    area: 'shell',
    layout: 'phone',
    region: '[data-section="notifications"]',
    async setup(page) {
      await listPhones(page)
      // Nothing is registered, so no push service is asked.
      const app = new FakeApp(page, { pushService: 'http://127.0.0.1:9' })
      app.on = true
      app.device = LISTED[0]!.id
      app.publicKey = PUBLIC_KEY
      app.way = 'google'
      await app.install()
      await openApp(page)
      await goTo(page, 'Settings')
      await page.locator('[data-section-link="notifications"]').tap()
      await expect(page.getByRole('switch', { name: 'Notifications on this phone' })).toBeChecked()
      await expect(page.locator('[data-field="phone-way"]')).toBeVisible()
      await expect(page.locator('[data-phone]')).toHaveCount(2)
    },
  },
  {
    // The season's tree with the parts' switch above it.
    id: 'workspace-sources',
    area: 'shell',
    layout: 'phone',
    async setup(page) {
      await openSeason(page)
      await expect(page.locator('.preset-picker__trigger')).toBeEnabled()
      await showPart(page, 'sources')
      await expect(page.locator('.sources-panel__tree [aria-level="1"]')).toBeVisible()
    },
  },
  {
    // A source's actions, which a desktop has behind a right click.
    id: 'source-menu',
    area: 'shell',
    layout: 'phone',
    region: '[data-menu="sources"]',
    walk: false,
    async setup(page) {
      await openApp(page)
      await openFile(page, 'multitrack.mkv')
      await showPart(page, 'sources')
      await page.locator('[data-action="source-menu"]').tap()
      // Instead of the walk: it opens with an item marked, from where the arrows go on.
      await expect(page.locator('[data-menu="sources"] [role="menubar"]')).toHaveAttribute(
        'aria-activedescendant',
        /./,
      )
    },
  },
  {
    // The whole part, with the header and the status bar.
    id: 'workspace-preview',
    area: 'picture',
    layout: 'phone',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Summary')
      await showPart(page, 'preview')
      await expect(page.locator('.preview-panel img[data-field="frame"]')).toBeVisible()
    },
  },
  {
    // A desktop shows the handles beside the magnifier (`crop-manual`); a phone does not.
    id: 'crop-handles',
    area: 'picture',
    layout: 'phone',
    region: '.preview-panel',
    async setup(page) {
      await openTab(page, 'letterbox.mkv', 'Dimensions')
      await expect(page.locator('[data-line="detection"]')).toContainText('Detected')
      await page
        .locator('[data-control="crop-mode"]')
        .getByRole('button', { name: 'Manual', exact: true })
        .click()
      await showPart(page, 'preview')
      await expect(page.locator('[data-crop-handle="top"]')).toBeVisible()
    },
  },
  {
    // A running, a waiting, a failed and a done job.
    id: 'queue-cards',
    area: 'shell',
    layout: 'phone',
    setup: showStates,
  },
  {
    id: 'job-menu',
    area: 'shell',
    layout: 'phone',
    region: '.job-menu__list',
    async setup(page) {
      await showStates(page)
      await openJobMenu(page)
    },
    async reopen(page) {
      await page.keyboard.press('Escape')
      await expect(page.locator('.job-menu__list')).toHaveCount(0)
      await openJobMenu(page)
    },
  },
  {
    id: 'job-cancel-question',
    area: 'shell',
    layout: 'phone',
    region: '.p-confirmdialog',
    async setup(page) {
      await showStates(page)
      await card(page, 'running').locator('[data-action="cancel"]').tap()
      await expect(page.getByRole('alertdialog', { name: 'Cancel this job?' })).toBeVisible()
    },
  },
]
