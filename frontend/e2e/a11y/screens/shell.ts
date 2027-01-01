import type { Page } from '@playwright/test'

import { addJobs, openApp, openFile, readQueue } from '../../support/app'
import { openFirstRun, withBuildMismatch, withoutFfmpeg } from '../../support/ffmpeg'
import { listPhones } from '../../support/phones'
import { expect } from '../../support/test'
import { choosePreset, goTo, openHelp, openSeason, openTab, showTab } from '../steps'
import type { Screen } from '../types'

// Its encoder is unavailable under the fake FFmpeg, so the job has errors with fixes.
const UNAVAILABLE_PRESET = 'h265-nvenc-1080p'
const QUICK_PRESET = 'h264-mkv-1080p'
// The settings sections of the web app; the desktop section is the desktop app's only.
const SETTINGS_SECTIONS = [
  'tools',
  'encoders',
  'output',
  'languages',
  'preview',
  'queue',
  'notifications',
  'appearance',
  'diagnostics',
] as const

async function addToQueue(page: Page, toast: string | RegExp = /^Queued · /): Promise<void> {
  const add = page.locator('.status-bar__add')
  await expect(add).toBeEnabled()
  await add.click()
  await expect(page.locator('.p-toast-message').filter({ hasText: toast })).not.toHaveCount(0)
}

/**
 * The queue with a done, a failed and a waiting job of multitrack.mkv. The failed one is
 * refused when it is added: a waiting job writes the same output. The app's add would not send
 * it, so it goes through the API.
 */
async function queueOfThree(page: Page): Promise<void> {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await choosePreset(page, QUICK_PRESET)
  await addToQueue(page)
  const waiting = (await readQueue(page.request)).jobs.find((job) => job.state === 'waiting')
  expect(waiting).toBeDefined()
  await addJobs(page.request, [waiting!.settings])
  await goTo(page, 'Queue')
  const view = page.locator('main[data-view="queue"]')
  const jobs = view.locator('[data-job]')
  await expect(jobs).toHaveCount(2)
  await view.getByRole('button', { name: 'Start', exact: true }).click()
  await expect(view.locator('[data-job][data-state="done"]')).toHaveCount(1, { timeout: 60_000 })
  await view.getByRole('button', { name: 'Stop', exact: true }).click()
  await goTo(page, 'Workspace')
  await addToQueue(page)
  await goTo(page, 'Queue')
  await expect(jobs).toHaveCount(3)
  await Promise.all(
    ['waiting', 'done', 'failed'].map((state) =>
      expect(view.locator(`[data-job][data-state="${state}"]`)).toHaveCount(1),
    ),
  )
}

/** The settings, once the phones are listed: the answer can be a line longer than "Loading", and
 * the browser then moves the scroll position to keep the section in place. */
async function openSettings(page: Page): Promise<void> {
  await openApp(page)
  await goTo(page, 'Settings')
  await expect(page.locator('[data-field="phones"]')).toBeVisible()
  await expect(page.locator('[data-field="phones"] [role="status"]')).toHaveCount(0)
}

export const screens: Screen[] = [
  {
    id: 'workspace-empty',
    area: 'shell',
    setup: openApp,
  },
  {
    // Open folder's menu of its other ways, opened from the keyboard: the focus is on its list.
    id: 'open-folder-menu',
    area: 'shell',
    region: '.sources-panel__folder-menu',
    async setup(page) {
      await openApp(page)
      const more = page.getByRole('button', { name: 'More ways to open a folder' })
      await more.focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.sources-panel__folder-menu [role="menu"]')).toBeFocused()
    },
  },
  {
    id: 'file-browser',
    area: 'shell',
    region: '.file-browser-dialog',
    async setup(page) {
      await openApp(page)
      await page.keyboard.press('ControlOrMeta+O')
      await expect(page.locator('.file-browser-dialog')).toBeVisible()
      await expect(page.locator('.file-browser__entry').first()).toBeVisible()
    },
  },
  {
    id: 'preset-picker',
    area: 'shell',
    region: '.preset-picker__popover',
    async setup(page) {
      await openApp(page)
      await openFile(page, 'multitrack.mkv')
      await page.locator('.preset-picker__trigger').click()
      await expect(page.locator('.preset-picker__list')).toBeVisible()
    },
  },
  {
    id: 'status-issues',
    area: 'shell',
    region: '.validation-summary__list',
    async setup(page) {
      await openApp(page)
      await openFile(page, 'multitrack.mkv')
      await choosePreset(page, UNAVAILABLE_PRESET)
      await page.locator('.validation-summary').click()
      await expect(page.locator('.validation-summary__list .rf-issue').first()).toBeVisible()
    },
  },
  {
    // The whole workspace with a file open; a short tab, since each tab is a screen of its own.
    id: 'toast',
    area: 'shell',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Tags')
      await addToQueue(page)
      // The pointer on the toast keeps it on screen for the checks.
      await page.locator('.p-toast-message').hover()
    },
  },
  {
    id: 'queue',
    area: 'shell',
    setup: queueOfThree,
  },
  {
    // E01's own edit, then the add asks about it.
    id: 'queue-guard',
    area: 'shell',
    region: '[data-state="changes"]',
    async setup(page) {
      await openSeason(page)
      // The question is about E01's own edits: a season opens as its group, Close group leaves E01.
      await page.locator('.group-banner [data-action="group-more"]').click()
      await page.getByRole('menuitem', { name: 'Close group' }).click()
      await expect(page.locator('.group-banner[data-state="member"]')).toBeVisible()
      await showTab(page, 'Video')
      await page.getByRole('switch', { name: 'Fast decode' }).click()
      await page.locator('.status-bar__add').click()
      await expect(page.getByRole('alertdialog')).toBeVisible()
    },
  },
  {
    // The add's menu, opened from the keyboard: the focus is on its list.
    id: 'add-menu',
    area: 'shell',
    region: '.status-bar__menu',
    async setup(page) {
      await openSeason(page)
      // The pointer, left on a language by the folder dialog, would keep its tooltip showing.
      await page.mouse.move(0, 0)
      const more = page.getByRole('button', { name: 'More ways to add to the queue' })
      await expect(more).toBeEnabled()
      await more.focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('.status-bar__menu [role="menu"]')).toBeFocused()
    },
  },
  {
    id: 'job-log',
    area: 'shell',
    region: '[data-component="job-log"]',
    async setup(page) {
      await queueOfThree(page)
      await page.locator('[data-job][data-state="failed"] [data-action="log"]').click()
      await expect(page.locator('[data-component="job-log"]')).toBeVisible()
    },
  },
  {
    id: 'help',
    area: 'shell',
    region: '.help-panel',
    async setup(page) {
      await openApp(page)
      await page.keyboard.press('F1')
      await expect(page.locator('.help-panel__article')).toBeVisible()
    },
  },
  {
    id: 'help-search',
    area: 'shell',
    region: '.help-panel',
    async setup(page) {
      await openApp(page)
      await openHelp(page)
      await page.getByRole('searchbox', { name: 'Search the help' }).fill('internet')
      await expect(page.locator('.help-panel__result').first()).toBeVisible()
    },
  },
  {
    id: 'activity',
    area: 'shell',
    async setup(page) {
      await openApp(page)
      await openFile(page, 'multitrack.mkv')
      await goTo(page, 'Activity')
      await expect(page.locator('main[data-view="activity"]')).toBeVisible()
    },
  },
  {
    id: 'presets',
    area: 'shell',
    async setup(page) {
      await openApp(page)
      await goTo(page, 'Presets')
      await expect(page.locator('.p-tree, [role="tree"]').first()).toBeVisible()
    },
  },
  {
    id: 'preset-name-dialog',
    area: 'shell',
    region: '.preset-name-dialog',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Summary')
      await page.getByRole('button', { name: 'Preset actions', exact: true }).click()
      await page.getByRole('menuitem', { name: 'Save as new preset…' }).click()
      await expect(page.locator('.preset-name-dialog')).toBeVisible()
      await expect(page.locator('.preset-picker__menu')).toHaveCount(0)
    },
  },
  {
    // The status bar and the editor in the error state, the whole page walked.
    id: 'status-error',
    area: 'shell',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Tags')
      await choosePreset(page, UNAVAILABLE_PRESET)
      await expect(page.locator('.validation-summary__part--error')).toBeVisible()
    },
  },
  {
    // The settings page with its navigation, every section walked in one go.
    id: 'settings',
    area: 'shell',
    async setup(page) {
      await openApp(page)
      await goTo(page, 'Settings')
      await expect(page.locator('[data-section-link="tools"]')).toBeVisible()
    },
  },
  ...SETTINGS_SECTIONS.map((section): Screen => ({
    id: `settings-${section}`,
    area: 'shell',
    region: `[data-section="${section}"]`,
    async setup(page) {
      await openSettings(page)
      await page.locator(`[data-section-link="${section}"]`).click()
      await expect(page.locator(`[data-section="${section}"]`)).toBeInViewport()
    },
  })),
  {
    // With phones in the list; `settings-notifications` has none.
    id: 'settings-notifications-phones',
    area: 'shell',
    region: '[data-section="notifications"]',
    async setup(page) {
      await listPhones(page)
      await openApp(page)
      await goTo(page, 'Settings')
      await page.locator('[data-section-link="notifications"]').click()
      await expect(page.locator('[data-phone]')).toHaveCount(2)
    },
  },
  {
    // The report shown to select by hand, as when the browser gives no clipboard.
    id: 'settings-diagnostics-report',
    area: 'shell',
    region: '[data-section="diagnostics"]',
    async setup(page) {
      await openSettings(page)
      await page.locator('[data-section-link="diagnostics"]').click()
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
      })
      await page.locator('[data-action="copy-diagnostics"]').click()
      await expect(page.locator('[data-section="diagnostics"] textarea')).toBeFocused()
    },
  },
  {
    // No FFmpeg: the offered builds with their source links open.
    id: 'first-run',
    area: 'shell',
    async setup(page) {
      await withoutFfmpeg(page)
      await openFirstRun(page)
      await page.locator('[data-build="default"] details summary').click()
    },
  },
  {
    id: 'settings-tools-mismatch',
    area: 'shell',
    region: '[data-section="tools"]',
    async setup(page) {
      await withBuildMismatch(page)
      await openApp(page)
      await goTo(page, 'Settings')
      await page.locator('[data-section-link="tools"]').click()
      await expect(page.locator('[data-field="mismatch-notice"]')).toBeInViewport()
      await page.locator('[data-action="toggle-programs"]').click()
      await expect(page.locator('[data-tool="ffprobe"]')).toBeVisible()
    },
  },
  {
    id: 'login',
    area: 'shell',
    async setup(page) {
      await page.goto('/')
      await expect(page.locator('.login-screen')).toBeVisible()
    },
  },
]
