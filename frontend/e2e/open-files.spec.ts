import { openSeason } from './a11y/steps'
import { openApp, openFile } from './support/app'
import { expect, test } from './support/test'

test('a file opened while another is shown becomes the shown one', async ({ page }) => {
  await openApp(page)
  const title = page.locator('h1[data-field="title"]')
  await openFile(page, 'letterbox.mkv')
  await expect(title).toHaveText('letterbox.mkv')
  await openFile(page, 'multitrack.mkv')
  await expect(title).toHaveText('multitrack.mkv')
  await expect(page.getByRole('treeitem', { selected: true })).toContainText('multitrack.mkv')
})

test('an episode is titled by its parsed name, with the file name as the tooltip', async ({
  page,
}) => {
  await openSeason(page)
  const title = page.locator('h1[data-field="title"]')
  await expect(title).toHaveText('Anime Show · S01E01 · Pilot')
  await expect(title).toHaveAttribute('title', 'Anime.Show.S01E01.Pilot.BluRay.x264-GRP.mkv')
})
