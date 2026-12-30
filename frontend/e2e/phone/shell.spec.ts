import { openApp, openFile } from '../support/app'
import { expectNoSidewaysScroll, isPhone } from '../support/phone'
import { expect, test } from '../support/test'

test('every view opens from the bar at the bottom', async ({ page }) => {
  await openApp(page)
  expect(await isPhone(page)).toBe(true)
  await expect(page.locator('.nav-rail')).toHaveCount(0)
  const bar = page.locator('.nav-bar')

  await bar.getByRole('button', { name: 'More' }).tap()
  await expect(page.locator('.nav-sheet')).toBeVisible()
  await expect(page.locator('.nav-sheet')).toHaveCSS('border-width', '1px 1px 0px')
  await expectNoSidewaysScroll(page, 'the More sheet')
  await page.locator('.nav-sheet').getByRole('button', { name: 'Close' }).tap()
  await expect(page.locator('.nav-sheet')).toHaveCount(0)

  await bar.getByRole('link', { name: 'Queue' }).tap()
  await expect(page.locator('main[data-view="queue"]')).toBeVisible()
  await expect(bar.locator('[aria-current]')).toHaveText('Queue')
  for (const view of ['Presets', 'Settings', 'Activity']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one view after the other
    await bar.getByRole('button', { name: 'More' }).tap()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one view after the other
    await page.locator('.nav-sheet').getByRole('link', { name: view }).tap()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one view after the other
    await expect(page.locator('h1').filter({ hasText: view })).toBeVisible()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one view after the other
    await expect(page.locator('.nav-sheet')).toHaveCount(0)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one view after the other
    await expect(bar.locator('[aria-current]')).toHaveText('More')
  }
})

test('the focus goes to the view chosen in More, and to the rail when the window becomes wide', async ({
  page,
}) => {
  await openApp(page)
  const more = page.locator('.nav-bar [data-action="more"]')
  const sheet = page.locator('.nav-sheet')
  const heading = page.locator('h1').filter({ hasText: 'Settings' })
  // The second time, Settings is the view that is open already.
  for (const time of ['first', 'second']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one time after the other
    await more.tap()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one time after the other
    await sheet.getByRole('link', { name: 'Settings' }).tap()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one time after the other
    await expect(sheet).toHaveCount(0)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one time after the other
    await expect(heading, `the ${time} time`).toBeFocused()
  }

  await more.tap()
  await expect(sheet).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 820 })
  await expect(page.locator('.nav-rail [aria-current="page"]')).toBeFocused()
})

test('the bar stays at the bottom edge when the phone is turned', async ({ page }) => {
  await openApp(page)
  const gap = async () => {
    const box = await page.locator('.nav-bar').boundingBox()
    return box === null ? null : Math.round(page.viewportSize()!.height - box.y - box.height)
  }
  expect(await gap()).toBe(0)
  await page.setViewportSize({ width: 839, height: 412 })
  await expect.poll(gap).toBe(0)
  expect(await isPhone(page)).toBe(true)
  // A tablet keeps the rail.
  await page.setViewportSize({ width: 820, height: 1180 })
  await expect(page.locator('.nav-rail')).toBeVisible()
  await expect(page.locator('.nav-bar')).toHaveCount(0)
})

test('a toast fits the screen and stays above the bar', async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.locator('.status-bar__add').tap()
  const toast = page.locator('.p-toast-message').first()
  await expect(toast).toBeVisible()
  const box = (await toast.boundingBox())!
  const bar = (await page.locator('.nav-bar').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y)

  const actions = toast.locator('.shell-toasts__actions button')
  await expect(actions).toHaveText(['Start now', 'Open queue', 'Undo'])
  for (const width of [320, 360, 412]) {
    // oxlint-disable eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize({ width, height: 780 })
    const tops = await actions.evaluateAll((found) =>
      found.map((button) => Math.round(button.getBoundingClientRect().top)),
    )
    expect(new Set(tops).size, `one row at ${width} px`).toBe(1)
    // oxlint-enable eslint/no-await-in-loop
  }
})
