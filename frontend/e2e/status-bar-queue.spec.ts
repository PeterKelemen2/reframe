import type { Page } from '@playwright/test'

import { openFile, readQueue } from './support/app'
import { openSeason, showTab } from './a11y/steps'
import { expect, test } from './support/test'

const MORE = 'More ways to add to the queue'

/** E01 on its own: a season opens as its group, and Close group leaves its shown file. */
async function episodeAlone(page: Page) {
  await page.locator('.group-banner [data-action="group-more"]').click()
  await page.getByRole('menuitem', { name: 'Close group' }).click()
  await expect(page.locator('.group-banner[data-state="member"]')).toBeVisible()
}

async function ownJobs(page: Page, known: Set<string>) {
  return (await readQueue(page.request)).jobs.filter((job) => !known.has(job.id))
}

test('the add’s menu queues the shown episode alone, by keyboard and by pointer', async ({
  page,
}) => {
  const known = new Set((await readQueue(page.request)).jobs.map((job) => job.id))
  await openSeason(page)
  const statusBar = page.locator('.status-bar')
  await expect(statusBar.locator('.status-bar__add')).toHaveText('Add 12 episodes to queue')
  const more = statusBar.getByRole('button', { name: MORE })

  await more.focus()
  await page.keyboard.press('Enter')
  await expect(more).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('menuitem')).toHaveText(['Add only E01 to queue'])
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await ownJobs(page, known)).length).toBe(1)
  const [job] = await ownJobs(page, known)
  expect(job?.settings.source.path).toMatch(/S01E01/)
  await expect(more).toBeFocused()

  // With another file open, the menu adds every open file too.
  await openFile(page, 'letterbox.mkv')
  await page.getByRole('tree').locator('[aria-level="2"]').first().click()
  await expect(statusBar.locator('.status-bar__add')).toHaveText('Add 12 episodes to queue')
  await more.click()
  await expect(page.getByRole('menuitem')).toHaveText([
    'Add only E01 to queue',
    'Add all open files',
  ])
  await page.getByRole('menuitem', { name: 'Add only E01 to queue' }).click()
  // The same output is refused as failed: the click reached the add.
  await expect.poll(async () => (await ownJobs(page, known)).length).toBe(2)
})

test('the question about unapplied edits opens over the add with no tooltip on it', async ({
  page,
}) => {
  await openSeason(page)
  await episodeAlone(page)
  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).click()

  const add = page.locator('.status-bar__add')
  await add.hover()
  await expect(page.locator('.p-tooltip')).toHaveText('Shortcut: Ctrl+Enter')
  await page.keyboard.press('ControlOrMeta+Enter')

  const guard = page.getByRole('alertdialog')
  await expect(guard).toContainText('Your changes to E01 are not in the group')
  await expect(page.locator('.p-tooltip')).toHaveCount(0)
  await expect(guard.getByRole('button', { name: 'Apply to group…' })).toBeFocused()
  // The pointer back on the add brings no tooltip, and nothing covers the question's buttons
  // (a trial click fails when another element would take the click).
  await add.hover()
  await page.waitForTimeout(300)
  await expect(page.locator('.p-tooltip')).toHaveCount(0)
  await Promise.all(
    ['Apply to group…', 'Queue without them', 'Cancel'].map((name) =>
      guard.getByRole('button', { name, exact: true }).click({ trial: true, timeout: 5_000 }),
    ),
  )

  await page.keyboard.press('Escape')
  await expect(guard).toBeHidden()
  await expect(add).toBeFocused()
})
