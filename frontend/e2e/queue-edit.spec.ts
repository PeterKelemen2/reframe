import { openApp, openFile, readQueue } from './support/app'
import { expect, test } from './support/test'

test('a queued job that is edited is updated in place, not added again', async ({
  page,
  request,
}) => {
  const known = new Set((await readQueue(request)).jobs.map((job) => job.id))
  const ownJobs = async () => (await readQueue(request)).jobs.filter((job) => !known.has(job.id))

  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.getByRole('button', { name: 'Add to queue', exact: true }).click()
  await expect.poll(async () => (await ownJobs()).length).toBe(1)
  const [first] = await ownJobs()

  const queue = page.locator('.nav-rail').getByRole('link', { name: 'Queue' })
  await queue.click()
  await page.locator(`[data-job="${first!.id}"] [data-action="edit"]`).click()
  await page.getByRole('tab', { name: 'Tags' }).click()
  const title = page.getByRole('combobox', { name: 'Title', exact: true })
  await title.fill('Changed in the queue')
  await title.press('Tab')

  await page.getByRole('button', { name: 'Update in queue', exact: true }).click()
  await expect(page.getByRole('button', { name: '1 queued · Open queue' })).toBeVisible()
  const jobs = await ownJobs()
  expect(jobs).toHaveLength(1)
  expect(jobs[0]?.state).toBe('waiting')
  expect(JSON.stringify(jobs[0]?.settings)).toContain('Changed in the queue')
  await request.delete(`/api/queue/${jobs[0]!.id}`)
})
