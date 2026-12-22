import type { Locator, Page } from '@playwright/test'

import { openApp, waitForStore } from './support/app'
import { expect, test } from './support/test'
import { openTab } from './a11y/steps'

async function openHelp(page: Page): Promise<Locator> {
  await page.keyboard.press('F1')
  const panel = page.locator('.help-panel')
  await expect(panel.locator('.help-panel__article')).toBeVisible()
  return panel
}

async function edges(panel: Locator): Promise<{ right: number; width: number }> {
  const box = await panel.boundingBox()
  return { right: Math.round((box?.x ?? 0) + (box?.width ?? 0)), width: box?.width ?? 0 }
}

test('F1 opens the help over an edit, a search opens its section, and the edit is still there', async ({
  page,
  baseURL,
}) => {
  const foreign: string[] = []
  page.on('request', (request) => {
    const { origin, protocol } = new URL(request.url())
    if (/^https?:$/.test(protocol) && origin !== baseURL) foreign.push(request.url())
  })
  await openTab(page, 'multitrack.mkv', 'Tags')
  const title = page.getByRole('combobox', { name: 'Title', exact: true })
  await title.fill('Edited before the help')
  await title.focus()

  const panel = await openHelp(page)
  const search = panel.getByRole('searchbox', { name: 'Search the help' })
  await expect(search).toBeFocused()
  await search.fill('without internet')
  await expect(panel.locator('.help-panel__result').first()).toContainText('Without internet')
  await page.keyboard.press('Enter')
  const heading = panel.getByRole('heading', { name: 'Without internet' })
  await expect(heading).toBeFocused()
  await expect(heading).toBeInViewport()

  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await expect(title).toBeFocused()
  await expect(title).toHaveValue('Edited before the help')
  expect(foreign, 'requests to another server').toEqual([])
})

test('the panel takes 70 to 80 % of the window, and all of a phone', async ({ page }) => {
  await openApp(page)
  const panel = await openHelp(page)
  /* oxlint-disable eslint/no-await-in-loop -- one window size after the other */
  for (const width of [1100, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 800 })
    // It slides in first.
    await expect.poll(() => edges(panel).then(({ right }) => right), `${width} px`).toBe(width)
    const share = (await edges(panel)).width / width
    expect(share, `${width} px`).toBeGreaterThanOrEqual(0.699)
    expect(share, `${width} px`).toBeLessThanOrEqual(0.801)
  }
  /* oxlint-enable eslint/no-await-in-loop */
  await page.setViewportSize({ width: 412, height: 839 })
  await expect.poll(() => edges(panel)).toEqual({ right: 412, width: 412 })

  // Narrow: the page list folds, and choosing a page folds it again.
  const pages = panel.getByRole('navigation', { name: 'Pages' })
  await expect(pages).toBeHidden()
  await panel.getByRole('button', { name: 'Pages' }).click()
  await pages.getByRole('button', { name: 'Getting FFmpeg' }).click()
  await expect(pages).toBeHidden()
  const article = panel.locator('.help-panel__article')
  const [scroll, client] = await article.evaluate((element) => {
    const box = element as unknown as { scrollWidth: number; clientWidth: number }
    return [box.scrollWidth, box.clientWidth]
  })
  expect(scroll, 'no sideways scroll').toBeLessThanOrEqual(client!)
})

test('a table splits no word and keeps short names on one line', async ({ page }) => {
  await openApp(page)
  const panel = await openHelp(page)
  await panel.getByRole('button', { name: 'Audio and subtitles', exact: true }).click()
  /** On how many lines the name in the first column of the subtitle actions is. */
  const lines = (name: string) =>
    panel
      .getByRole('cell', { name, exact: true })
      .locator('strong')
      .evaluate((element) => {
        const text = element as unknown as { getClientRects: () => { length: number } }
        return text.getClientRects().length
      })
  /* oxlint-disable eslint/no-await-in-loop -- one window size after the other */
  for (const width of [412, 1100, 1440]) {
    await page.setViewportSize({ width, height: 800 })
    expect(await lines('Convert'), `${width} px`).toBe(1)
    if (width > 412) expect(await lines('Burn in'), `${width} px`).toBe(1)
  }
  /* oxlint-enable eslint/no-await-in-loop */
})

test('the help keeps its place while it is closed', async ({ page }) => {
  await openApp(page)
  const panel = await openHelp(page)
  await panel.locator('.help-panel__article a[data-help-page="ffmpeg"]').first().click()
  await panel.locator('.help-panel__article a[data-help-anchor="without-internet"]').first().click()
  await expect(panel.getByRole('heading', { name: 'Without internet' })).toBeInViewport()
  await panel.getByRole('button', { name: 'Close' }).click()
  await expect(panel).toBeHidden()
  await waitForStore(page, 'help', 'open', false)
  await page.locator('.nav-rail [data-action="help"]').click()
  await expect(panel.getByRole('heading', { name: 'Without internet' })).toBeInViewport()
})
