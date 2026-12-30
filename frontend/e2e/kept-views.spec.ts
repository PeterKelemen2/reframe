import { goTo, openAdvanced, openTab } from './a11y/steps'
import { openApp } from './support/app'
import { expect, test } from './support/test'

// Low, so that the editor scrolls.
test.use({ viewport: { width: 1280, height: 560 } })

test('the editor comes back from another view as it was left', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Video')
  await openAdvanced(page)
  const panels = page.locator('.video-tab__content')
  // It has nothing to scroll until the options have unfolded.
  const scrolled = () =>
    panels.evaluate((element) => {
      element.scrollTop = 200
      return element.scrollTop
    })
  await expect.poll(scrolled).toBe(200)
  await goTo(page, 'Queue')
  await expect(page.locator('main[data-view="queue"]')).toBeVisible()
  await expect(page.locator('.workspace')).toHaveCount(0)
  await goTo(page, 'Workspace')
  await expect(page.locator('[data-section="advanced"] .rf-section__toggle')).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect.poll(() => panels.evaluate((element) => element.scrollTop)).toBe(200)
})

test('nothing of a view that is left stays over the next one', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Summary')
  await page.locator('.preset-picker__trigger').click()
  const popover = page.locator('.preset-picker__popover')
  await expect(popover).toBeVisible()
  await page.evaluate(
    "history.pushState({}, '', '/queue'); dispatchEvent(new PopStateEvent('popstate', { state: {} }))",
  )
  await expect(page.locator('main[data-view="queue"]')).toBeVisible()
  await expect(popover).toHaveCount(0)
  await goTo(page, 'Workspace')
  await page.locator('.preset-picker__trigger').click()
  await expect(popover).toBeVisible()
})

test('Presets shows the preset that is asked for when it comes back', async ({ page }) => {
  await openApp(page)
  await goTo(page, 'Presets')
  const selected = page.locator('.preset-tree__preset[aria-selected="true"]')
  await expect(selected).toHaveCount(1)
  const other = page.locator('.preset-tree__preset[aria-selected="false"]').first()
  const id = await other.getAttribute('data-preset')
  await other.click()
  await expect(selected).toHaveAttribute('data-preset', id!)
  await goTo(page, 'Workspace')
  await goTo(page, 'Presets')
  await expect(selected).toHaveCount(1)
  await expect(selected).not.toHaveAttribute('data-preset', id!)
})
