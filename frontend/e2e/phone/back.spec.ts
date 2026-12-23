import type { Locator, Page } from '@playwright/test'

import { editSeason, goTo, openHelp, showTab } from '../a11y/steps'
import { CROP_DETECTION, openApp, openFile, waitForStore } from '../support/app'
import { showPart } from '../support/phone'
import { expect, test } from '../support/test'

/**
 * Playwright cannot press the Back button of Android. Chromium sends an Escape to the same close
 * watcher, so an Escape that the page does not see as a key is what Back does to the page.
 */
async function hideEscapeKey(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const listen = Reflect.get(globalThis, 'addEventListener') as (
      type: string,
      listener: (event: {
        key: string
        isTrusted: boolean
        stopImmediatePropagation(): void
      }) => void,
      capture: boolean,
    ) => void
    listen(
      'keydown',
      (event) => {
        const shown = Reflect.get(globalThis, 'keyShown') === true
        if (event.key === 'Escape' && event.isTrusted && !shown) event.stopImmediatePropagation()
      },
      true,
    )
  })
}

const back = (page: Page): Promise<void> => page.keyboard.press('Escape')

/** Still open after the time that a closing one takes to fade out. */
async function staysOpen(overlay: Locator): Promise<void> {
  await overlay.page().waitForTimeout(500)
  await expect(overlay).toBeVisible()
}

/** An Escape that the page does see as a key. */
async function escapeKey(page: Page): Promise<void> {
  await page.evaluate(() => Reflect.set(globalThis, 'keyShown', true))
  await page.keyboard.press('Escape')
  await page.evaluate(() => Reflect.set(globalThis, 'keyShown', false))
}

test('Back closes the topmost overlay, and only that one', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has CloseWatcher')
  await hideEscapeKey(page)
  await openApp(page)
  await openFile(page, 'multitrack.mkv')

  const more = page.locator('.nav-bar [data-action="more"]')
  const closes = async (overlay: Locator, below?: Locator): Promise<void> => {
    await expect(overlay).toBeVisible()
    await back(page)
    await expect(overlay).toHaveCount(0)
    if (below !== undefined) await staysOpen(below)
  }

  await more.tap()
  await closes(page.locator('.nav-sheet'))
  await expect(more).toBeFocused()
  await openHelp(page)
  await closes(page.locator('.help-panel'))

  await page.locator('.preset-picker__trigger').tap()
  await closes(page.locator('.preset-picker__popover'))
  await page.locator('.preset-picker__actions').tap()
  await closes(page.locator('.preset-picker__menu'))

  // A list and a picker over a dialog.
  await showTab(page, 'Audio')
  await page.locator('[data-select="all"]').tap()
  await page.locator('[data-action="bulk-edit"]').tap()
  const bulk = page.locator('.bulk-edit')
  await bulk.getByRole('checkbox', { name: 'Set the language' }).tap()
  await bulk.locator('.language-picker__trigger').tap()
  await closes(page.locator('.language-picker-dialog'), bulk)
  // The key itself still closes one, too.
  await bulk.locator('.language-picker__trigger').tap()
  await expect(page.locator('.language-picker-dialog')).toBeVisible()
  await escapeKey(page)
  await expect(page.locator('.language-picker-dialog')).toHaveCount(0)
  await staysOpen(bulk)
  await closes(bulk)

  await page.locator('[data-list="audio"] [role="combobox"]').first().tap()
  await closes(page.locator('.p-select-overlay'))

  await showPart(page, 'preview')
  await page.locator('.preview-panel [data-action="enlarge"]').tap()
  await closes(page.locator('.preview-dialog'))
  await expect(page.locator('.editor-tabs')).toHaveCount(1)
})

test('Back closes a popover over the matrix, then the matrix', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium has CloseWatcher')
  await hideEscapeKey(page)
  await openApp(page)
  await editSeason(page)
  await page.locator('[data-action="check-group"]').tap()
  const matrix = page.locator('.matrix-dialog')
  await matrix.locator('.matrix__cell').first().tap()
  const popover = page.locator('.matrix-popover')
  await expect(popover).toBeVisible()
  await back(page)
  await expect(popover).toHaveCount(0)
  await staysOpen(matrix)
  // The key itself closes the popover only, too.
  await matrix.locator('.matrix__cell').first().tap()
  await expect(popover).toBeVisible()
  await escapeKey(page)
  await expect(popover).toHaveCount(0)
  await staysOpen(matrix)
  await back(page)
  await expect(matrix).toHaveCount(0)
})

/** Reloads the page and answers its question, if it asks one, with *Leave*. */
async function askedOnReload(page: Page): Promise<boolean> {
  let asked = false
  page.once('dialog', async (dialog) => {
    asked = dialog.type() === 'beforeunload'
    await dialog.accept()
  })
  await page.reload()
  page.removeAllListeners('dialog')
  await expect(page.locator('.workspace__header')).toBeVisible()
  return asked
}

async function typeTitle(page: Page): Promise<void> {
  await showTab(page, 'Tags')
  const title = page.locator('[data-tag="title"] input')
  await title.tap()
  await title.fill('My own title')
  await title.blur()
  await waitForStore(page, 'editor', 'jobChanged', true)
}

test('leaving the page asks while an edit is nowhere else', async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  expect(await askedOnReload(page), 'nothing was edited').toBe(false)

  await openFile(page, 'multitrack.mkv')
  await typeTitle(page)
  expect(await askedOnReload(page), 'an edit').toBe(true)

  await openFile(page, 'multitrack.mkv')
  await typeTitle(page)
  await page.locator('.status-bar__add').tap()
  await goTo(page, 'Queue')
  await expect(page.locator('.queue-cards [data-job]').last()).toBeVisible()
  await goTo(page, 'Workspace')
  expect(await askedOnReload(page), 'the queue has the edit').toBe(false)
})

test('leaving the page asks for the edits of a season', async ({ page }) => {
  await openApp(page)
  await editSeason(page)
  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).tap()
  await waitForStore(page, 'editor', 'groupChanged', true)
  expect(await askedOnReload(page), 'an edit').toBe(true)

  await editSeason(page)
  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).tap()
  await waitForStore(page, 'editor', 'groupChanged', true)
  await page.locator('.status-bar__add').tap()
  await page.locator('.queue-group-dialog [data-role="valid"]').tap({ timeout: CROP_DETECTION })
  await waitForStore(page, 'editor', 'groupChanged', false)
  expect(await askedOnReload(page), 'the queue has the edit').toBe(false)
})

test('a pull at the top of a view does not reload the page', async ({ page }) => {
  await openApp(page)
  await expect(page.locator('html')).toHaveCSS('overscroll-behavior-y', 'none')
})
