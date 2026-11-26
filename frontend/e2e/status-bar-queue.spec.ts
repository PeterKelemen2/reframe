import type { Page } from '@playwright/test'

import { CROP_DETECTION, openFile, readQueue } from './support/app'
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
  // The add comes first, with its shortcut where it can be read without hovering.
  await expect(page.getByRole('menuitem')).toHaveText([
    'Add 12 episodes to queue Ctrl+Enter',
    'Add only E01 to queue',
  ])
  await expect(page.getByRole('menuitem').first()).toHaveAttribute(
    'aria-keyshortcuts',
    'Control+Enter',
  )
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await ownJobs(page, known)).length).toBe(1)
  const [job] = await ownJobs(page, known)
  expect(job?.settings.source.path).toMatch(/S01E01/)
  await expect(more).toBeFocused()
  // The queued episode's row says so; the season is not all queued, so the add stays.
  const rows = page.getByRole('tree').locator('[aria-level="2"]')
  await expect(rows.filter({ has: page.locator('[data-state="queued"]') })).toHaveCount(1)
  await expect(rows.first().locator('[data-state="queued"]')).toHaveCount(1)

  // With another file open, the menu adds every open file too.
  await openFile(page, 'letterbox.mkv')
  await rows.first().click()
  await expect(statusBar.locator('.status-bar__add')).toHaveText('Add 12 episodes to queue')
  await more.click()
  await expect(page.getByRole('menuitem')).toHaveText([
    'Add 12 episodes to queue Ctrl+Enter',
    'Add only E01 to queue',
    'Add all open files',
  ])
  await page.getByRole('menuitem', { name: 'Add only E01 to queue' }).click()
  // E01, open alone, writes the output of its queued job: nothing is sent, and the toast says so.
  await expect(
    page.locator('.p-toast-message').filter({ hasText: 'The file was not queued' }),
  ).toContainText('in the queue', { timeout: CROP_DETECTION })
  expect(await ownJobs(page, known)).toHaveLength(1)
})

test('a queued season says so in the add until its settings change, and is not queued twice', async ({
  page,
}) => {
  const known = new Set((await readQueue(page.request)).jobs.map((job) => job.id))
  await openSeason(page)
  const add = page.locator('.status-bar__add')
  await add.click()
  const differ = page.getByRole('dialog', { name: 'Episodes differ from E01' })
  await differ.getByRole('button', { name: 'Queue all' }).click({ timeout: CROP_DETECTION })
  await expect(page.getByText('12 episodes queued')).toBeVisible({ timeout: CROP_DETECTION })
  await expect(add).toHaveText('12 queued · Open queue')
  await expect(add).toBeEnabled()
  await expect(add).toBeFocused()
  const rows = page.getByRole('tree').locator('[aria-level="2"]')
  await expect(rows.locator('[data-state="queued"]')).toHaveCount(12)

  // The shortcut adds again: at once, without the question, nothing is sent.
  await page.keyboard.press('ControlOrMeta+Enter')
  await expect(
    page.locator('.p-toast-message').filter({ hasText: '12 episodes not queued' }),
  ).toContainText('already in the queue')
  await expect(differ).toBeHidden()
  expect(await ownJobs(page, known)).toHaveLength(12)

  // A changed setting: the add queues again.
  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).click()
  await expect(add).toHaveText('Add 12 episodes to queue')

  // Back as it was: queued again, from the queue's jobs.
  await page.getByRole('switch', { name: 'Fast decode' }).click()
  await expect(add).toHaveText('12 queued · Open queue')
  await add.click()
  await expect(page).toHaveURL(/\/queue$/)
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
