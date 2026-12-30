import type { Locator, Page } from '@playwright/test'

import { editSeason } from './a11y/steps'
import {
  CROP_DETECTION,
  changeSettings,
  expand,
  openApp,
  openNaming,
  readQueue,
  readSettings,
  waitForStore,
} from './support/app'
import { expect, test } from './support/test'

const FOLDER = 'Anime.Show.S01.BluRay.x264-GRP'
const GROUP = 'Anime Show S01'
const EPISODES = Array.from({ length: 12 }, (_, index) => `E${String(index + 1).padStart(2, '0')}`)
// The fixture's episode titles, E01 to E12, as its file names carry them.
const TITLES = [
  'Pilot',
  'Departure',
  'Storm',
  'Signal',
  'Echoes',
  'Harbor',
  'Embers',
  'Drift',
  'Lantern',
  'Tides',
  'Static',
  'Homecoming',
]
const TEMPLATE = '{name} - S{season:02}E{episode:02}< - {sub_title}>'
const SEPARATOR = '/output/naming/word_separator'

// Tall enough for the matrix's virtual scroller to render all twelve rows at once.
test.use({ viewport: { width: 1600, height: 1200 } })

let separator: string | undefined

test.beforeEach(async ({ request }) => {
  separator = (await readSettings(request)).output?.naming?.word_separator
})

test.afterEach(async ({ request }) => {
  await changeSettings(request, [{ op: 'replace', path: SEPARATOR, value: separator ?? 'keep' }])
})

/** Picks `option` in the drop-down labelled `label` inside `scope`. */
async function choose(page: Page, scope: Locator, label: string, option: string): Promise<void> {
  // A pick can take a warning away above the next drop-down, which then moves up.
  await expand(scope.getByRole('combobox', { name: label, exact: true }))
  // Bitrates are written with a no-break space before the unit.
  const name = new RegExp(`^${option.replaceAll(' ', '\\s')}$`)
  await page.getByRole('option', { name }).click()
}

/** Sets one output track's encoder, a 5.1 mixdown, its bitrate and its name. */
async function editAudio(
  page: Page,
  index: number,
  encoder: string,
  bitrate: string,
  name: string,
): Promise<void> {
  const row = page.locator(`[data-list="audio"] [data-path="audio[${index}]"]`)
  await choose(page, row, 'Encoder', encoder)
  await choose(page, row, 'Mixdown', '5.1')
  await choose(page, row, 'Bitrate', bitrate)
  await rename(row.locator(`[data-metadata="audio[${index}].metadata"]`), name)
}

async function rename(block: Locator, name: string): Promise<void> {
  await block.locator('[data-action="metadata-toggle"]').click()
  const field = block.getByRole('textbox', { name: 'Name', exact: true })
  await field.fill(name)
  await field.blur()
}

test('a season folder: edit the group, check the matrix, queue the group', async ({
  page,
  request,
}) => {
  const known = new Set((await readQueue(request)).jobs.map((job) => job.id))

  // The group's naming comes from Settings → Output, whose separator keeps the dots by default.
  await openApp(page)
  await page.getByRole('link', { name: 'Settings' }).click()
  await choose(page, page.locator('body'), 'Word separator', 'Space')
  await expect
    .poll(async () => (await readSettings(request)).output?.naming?.word_separator)
    .toBe('space')
  await page.getByRole('link', { name: 'Workspace' }).click()

  await page.getByRole('button', { name: 'Open folder…' }).click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator(`.file-browser__entry[data-name="${FOLDER}"]`).click()
  await expect(browser.locator('[data-role="crumb"][aria-current="location"]')).toHaveText(FOLDER)
  await browser.getByRole('button', { name: 'Choose this folder' }).click()
  await expect(browser).toBeHidden()

  const tree = page.getByRole('tree')
  const group = tree.locator(`[data-group="${GROUP}"]`)
  await expect(tree.locator('[aria-level="1"]')).toHaveCount(1)
  await expect(group.locator('[data-field="count"]')).toHaveText('12 files')
  // The tree is flat: the members follow their group's row, and this is the only group.
  const members = tree.locator('[aria-level="2"]')
  await expect(members.locator('.source-item__label')).toHaveText(EPISODES)
  // A row leads with its episode and title; the file name is its tooltip.
  await expect(members.locator('.source-item__episode')).toHaveText(
    EPISODES.map((episode, index) => `${episode} ${TITLES[index]}`),
  )
  // The open episode belongs to the group: the status bar's primary add is the season's.
  const statusBar = page.locator('.status-bar')
  await expect(statusBar.locator('.status-bar__add')).toHaveText('Add 12 episodes to queue')
  // Its menu has the shown episode alone; Add all open files would add the same twelve jobs.
  await statusBar.getByRole('button', { name: 'More ways to add to the queue' }).click()
  await expect(page.getByRole('menuitem')).toHaveText([
    'Add 12 episodes to queue Ctrl+Enter',
    'Add only E01 to queue',
  ])
  await page.keyboard.press('Escape')
  await expect(members.and(page.locator('[data-match="near"]'))).toHaveCount(2)
  const e05 = members.filter({ hasText: 'E05' })
  await expect(e05).toHaveAttribute('data-match', 'near')
  await expect(e05.locator('[data-field="difference"]')).toHaveText(
    '1 extra track (English AC-3 2.0 "Commentary")',
  )

  // A season folder opens as its group.
  await expect(group.getByRole('button', { name: 'Edit group' })).toHaveCount(0)
  const banner = page.locator('.group-banner')
  await expect(banner.locator('[data-field="title"]')).toHaveText(
    `Editing group “${GROUP}” (12 files) — showing E01`,
  )

  await page.getByRole('tab', { name: 'Audio' }).click()
  await editAudio(page, 0, 'Opus', '448 kb/s', 'Japanese 5.1')
  await editAudio(page, 1, 'AC-3', '640 kb/s', 'English 5.1')
  // E01's subtitle flags are the example's already, so a flag change would derive nothing.
  await page.getByRole('tab', { name: 'Subtitles' }).click()
  await rename(
    page.locator('[data-list="subtitles"] [data-metadata="subtitles[1].metadata"]'),
    'Full subtitles',
  )

  await banner.getByRole('button', { name: 'Check group' }).click()
  const matrix = page.getByRole('dialog', { name: `Check group “${GROUP}”` })
  const rows = matrix.locator('tbody tr')
  const row = (episode: string) =>
    rows.filter({ has: page.locator('.matrix__label', { hasText: episode }) })
  const marks = rows.locator('.matrix__file .matrix__mark')
  const ok = (problems: Record<string, string>) => EPISODES.map((e) => problems[e] ?? '✓')
  await expect(rows.locator('.matrix__label')).toHaveText(EPISODES)
  // A mark is a drawn icon; `data-mark` holds the glyph `reframe batch` prints.
  const markOf = (cell: string) => row('E11').locator(`[data-cell="${cell}"] .matrix__mark`)
  const shownMarks = () => marks.evaluateAll((els) => els.map((el) => el.getAttribute('data-mark')))
  await expect.poll(shownMarks).toEqual(ok({ E05: '⚠', E11: '✗' }))
  await expect(markOf('audio:1')).toHaveAttribute('data-mark', '✗')
  await expect(markOf('subtitle:0')).toHaveAttribute('data-mark', '≈')

  // E11 is below the table's fold. The popover closes when the table scrolls, so the scroll that
  // brings E11 into view ends before the click.
  const e11 = row('E11').locator('.matrix__file')
  await e11.scrollIntoViewIfNeeded()
  await page.evaluate(() => {
    // This file is type-checked without the DOM library.
    const frame = Reflect.get(globalThis, 'requestAnimationFrame') as (next: () => void) => void
    return new Promise<void>((resolve) => frame(() => frame(resolve)))
  })
  await e11.click()
  await page.getByRole('button', { name: 'Make the rule optional' }).click()
  await expect(markOf('audio:1')).toHaveAttribute('data-mark', '–')
  await expect.poll(shownMarks).toEqual(ok({ E05: '⚠', E11: '⚠' }))
  await matrix.getByRole('button', { name: 'Close' }).click()
  await expect(matrix).toBeHidden()

  await page.getByRole('tab', { name: 'Summary' }).click()
  const output = page.locator('[data-card="output"]')
  await openNaming(output)
  const template = output.getByRole('combobox', { name: 'Template', exact: true })
  await template.fill(TEMPLATE)
  await template.blur()
  await expect(output.getByTestId('naming-result')).toHaveText('Anime Show - S01E01 - Pilot.mkv')

  await statusBar.getByRole('button', { name: 'Add 12 episodes to queue' }).click()
  const toast = page.locator('.p-toast-message').filter({ hasText: '12 episodes queued' })
  await expect(toast).toBeVisible({ timeout: CROP_DETECTION })
  // Its preset, and the two ways on: Start now and Open queue.
  await expect(toast).toContainText('H.265 MKV 1080p')
  await expect(toast.getByRole('button', { name: 'Start now' })).toBeVisible()
  const openQueue = toast.getByRole('button', { name: 'Open queue' })
  await expect(openQueue).toBeVisible()
  // The add says that the season is queued, and each episode's row does too.
  await expect(statusBar.locator('.status-bar__add')).toHaveText('12 queued · Open queue')
  await expect(members.locator('[data-state="queued"]')).toHaveCount(12)
  const jobs = (await readQueue(request)).jobs
    .filter((job) => !known.has(job.id))
    .toSorted((a, b) => a.position - b.position)
  expect(jobs.map((job) => job.settings.output?.path?.split('/').at(-1))).toEqual(
    EPISODES.map((episode, index) => `Anime Show - S01${episode} - ${TITLES[index]}.mkv`),
  )
  const audio = jobs.map((job) =>
    (job.settings.audio ?? []).map((track) => [
      track.encoder,
      track.mixdown,
      track.bitrate,
      track.metadata?.name,
    ]),
  )
  const both = [
    ['libopus', '5.1', 448, 'Japanese 5.1'],
    ['ac3', '5.1', 640, 'English 5.1'],
  ]
  expect(audio).toEqual(EPISODES.map((episode) => (episode === 'E11' ? both.slice(0, 1) : both)))
  expect(new Set(jobs.map((job) => job.settings.preset_name))).toEqual(new Set(['H.265 MKV 1080p']))

  await openQueue.click()
  await expect(page).toHaveURL(/\/queue$/)
  await expect(toast).toHaveCount(0)
  const presets = page.locator('.queue-table [data-field="preset"]')
  await expect(presets.last()).toHaveText('H.265 MKV 1080p')
})

test('a season with the preset as it is: the matrix and the queue name what differs from E01', async ({
  page,
  request,
}) => {
  const known = new Set((await readQueue(request)).jobs.map((job) => job.id))
  await openApp(page)
  await page.getByRole('button', { name: 'Open folder…' }).click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator(`.file-browser__entry[data-name="${FOLDER}"]`).click()
  await browser.getByRole('button', { name: 'Choose this folder' }).click()
  await expect(browser).toBeHidden()
  await expect(page.locator('.group-banner[data-state="group"]')).toBeVisible()
  await page.locator('.group-banner').getByRole('button', { name: 'Check group' }).click()

  const matrix = page.getByRole('dialog', { name: `Check group “${GROUP}”` })
  const audio = (episode: string) =>
    matrix
      .locator('tbody tr')
      .filter({ has: page.locator('.matrix__label', { hasText: episode }) })
      .locator('[data-cell^="audio:"]')
      .first()
  // The first row takes the focus, not the dialog's Maximize.
  await expect(matrix.locator('[data-row-mark]:focus')).toContainText('E01')
  await expect(matrix.locator('thead th').nth(2)).toContainText('Audio')
  await expect(audio('E05')).toHaveAttribute('data-differs', 'true')
  await expect(audio('E05').locator('[data-sign="extra"]')).toHaveText('English Commentary')
  await expect(audio('E05')).toHaveAccessibleName(/^Audio.*, E05: Differs from E01: extra track/)
  await expect(audio('E11').locator('[data-sign="absent"]')).toHaveText('English Dub')
  await expect(audio('E02')).not.toHaveAttribute('data-differs')
  // The downmix warnings of (nearly) every episode show once, above the rows, and mark no row.
  const shared = matrix.locator('[data-role="shared-issues"]')
  await expect(shared.locator('[data-code="audio.lossless_downmix"]')).toHaveCount(2)
  await expect(shared.locator('[data-role="without"]')).toHaveText(['Not in E11.'])
  await expect(shared.locator('[data-scope="group"]').first()).toContainText('For all 12 files:')
  const marks = () =>
    matrix
      .locator('tbody tr .matrix__file')
      .evaluateAll((els) => els.map((el) => `${el.textContent?.trim()} ${el.dataset.status}`))
  await expect
    .poll(marks)
    .toEqual(EPISODES.map((e) => `${e} ${e === 'E05' || e === 'E11' ? 'warning' : 'ok'}`))
  await matrix.getByText('Problems only').click()
  await expect(matrix.locator('tbody tr .matrix__label')).toHaveText(['E05', 'E11'])
  await matrix.getByRole('button', { name: 'Close' }).click()

  await page
    .locator('.status-bar')
    .getByRole('button', { name: 'Add 12 episodes to queue' })
    .click()
  const question = page.getByRole('dialog', { name: 'Episodes differ from E01' })
  await expect(question).toBeVisible({ timeout: CROP_DETECTION })
  await expect(question).toContainText('2 episodes differ from E01')
  // What each output gets, from the file's own job, and what (nearly) every file shares.
  await expect(question.locator('[data-role="differing"] li')).toHaveText([
    /^\s*E05\s+The output also gets English AC-3 2\.0 “Commentary” as AAC Stereo\.$/,
    /^\s*E11\s+The output has Japanese audio only, without English DTS-HD MA 5\.1 “English Dub”\.$/,
  ])
  // The warnings the matrix shows above its rows, with the file that lacks one.
  await expect(question.locator('[data-role="shared-title"]')).toHaveText(
    'On most of the 12 episodes:',
  )
  await expect(question.locator('[data-role="shared"] li')).toHaveText([
    /lossless 5\.1 \(TrueHD\) is downmixed to AAC Stereo at 160 kb\/s\.$/,
    /lossless 5\.1 \(DTS-HD MA\) is downmixed to AAC Stereo at 160 kb\/s\. Not in E11\.$/,
  ])
  // Queueing is the answer it leads to; Check group and Cancel are quieter.
  await expect(question.getByRole('button', { name: 'Queue all' })).toBeFocused()
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(question).toBeHidden()
  const added = (await readQueue(request)).jobs.filter((job) => !known.has(job.id))
  expect(added).toEqual([])

  // Check group from the question: the matrix opens on E05, and its footer queues the season
  // without asking again. With two episodes that differ, its primary queues only the ten like
  // E01; Queue all takes every episode.
  await page.locator('.status-bar__add').click()
  await question.getByRole('button', { name: 'Check group' }).click({ timeout: CROP_DETECTION })
  await expect(matrix).toBeVisible()
  await expect(matrix.locator('[data-row-mark]:focus')).toContainText('E05')
  await expect(matrix.getByRole('button', { name: 'Queue 10 like E01' })).toBeVisible()
  await matrix.getByRole('button', { name: 'Queue all 12' }).click()
  await expect(matrix).toBeHidden({ timeout: CROP_DETECTION })
  await expect(question).toBeHidden()
  await expect(
    page.locator('.p-toast-message').filter({ hasText: '12 episodes queued' }),
  ).toBeVisible()
  await expect(page.locator('.status-bar__add')).toHaveText('12 queued · Open queue')
  await expect(page.locator('.status-bar__add')).toBeFocused()
  const queued = (await readQueue(request)).jobs.filter((job) => !known.has(job.id))
  expect(queued).toHaveLength(12)
})

test('a popover of the matrix stays at its button when an answer draws the rows anew', async ({
  page,
}) => {
  await editSeason(page)
  await page.locator('.group-banner [data-action="check-group"]').click()
  const matrix = page.locator('.matrix-dialog')
  const row = matrix.locator('tbody tr').filter({ hasText: 'E03' })
  const edit = row.locator('[data-role="edit-name"]')
  await waitForStore(page, 'editor', 'resolving', false)
  await edit.click()
  const popover = page.locator('.matrix-popover')
  const season = popover.locator('[data-field="season"]')
  await expect(season).toBeVisible()

  const old = await edit.elementHandle()
  await season.fill('one')
  await season.press('Enter')
  // The message makes the popover taller, and it finds its place again.
  await expect(popover.locator('.name-fields__issue')).toBeVisible()
  expect(await old?.evaluate((button) => button.isConnected)).toBe(false)
  const gap = async () => {
    const [button, box] = [await edit.boundingBox(), await popover.boundingBox()]
    if (button === null || box === null) return null
    const across = Math.max(box.x - (button.x + button.width), button.x - (box.x + box.width))
    const along = Math.max(box.y - (button.y + button.height), button.y - (box.y + box.height))
    return Math.max(across, along)
  }
  // The popover moves as the next frame is drawn, which `poll` would not wait for.
  await page.evaluate(
    'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  )
  expect(await gap()).toBeLessThan(20)
  await page.keyboard.press('Escape')
  await expect(popover).toHaveCount(0)
  await expect(edit).toBeFocused()
})
