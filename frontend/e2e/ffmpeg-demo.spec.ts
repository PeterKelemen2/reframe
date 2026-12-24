import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { basename } from 'node:path'

import { test as base, type Page } from '@playwright/test'

import { choosePreset, goTo } from './a11y/steps'
import { openApp, openFile, readQueue } from './support/app'
import {
  availableRow,
  goToTools,
  installedRow,
  installFromFile,
  openAvailable,
  startBuildServer,
  toolsSection,
  useBuild,
  type BuildServer,
  type Mode,
} from './support/builds'
import { expect } from './support/test'

/** The demo of the FFmpeg build manager, items 1, 3, 5 and 6, each on a server of its own. */
const test = base.extend<{ mode: Mode; builds: BuildServer }>({
  mode: ['web', { option: true }],
  builds: async ({ mode }, use) => {
    const builds = await startBuildServer(mode)
    await use(builds)
    await builds.stop()
  },
  baseURL: async ({ builds }, use) => use(builds.url),
})

/** The status of the list of releases, as the server words it. */
const problem = (page: Page) => toolsSection(page).locator('[data-field="list-problem"]')

async function openTools(page: Page): Promise<void> {
  await openApp(page)
  await goToTools(page)
}

test('install the newest 8.1 build, use it, use the old one again: one download', async ({
  page,
  builds,
}) => {
  const { releases } = builds
  const asked: string[] = []
  page.on('request', (request) => asked.push(new URL(request.url()).pathname))
  const setup = releases.requests()

  await openTools(page)
  await expect(installedRow(page, releases.recommended)).toHaveAttribute('data-in-use', 'true')
  await expect(toolsSection(page).locator('li[data-build-id]')).toHaveCount(1)
  // Nothing asks for the list before the user opens it.
  expect(asked).not.toContain('/api/system/tools/releases')
  expect(releases.requests()).toEqual(setup)

  await openAvailable(page)
  expect(releases.requests()).toEqual([...setup, '/api'])
  const newest = availableRow(page, releases.newest)
  await expect(toolsSection(page).locator('[data-group="newest"]')).toContainText('8.1.4')
  await expect(newest).toHaveAttribute('data-state', 'available')
  await newest.locator('[data-action="install-only"]').click()
  await expect(installedRow(page, releases.newest)).toHaveAttribute('data-in-use', 'false')
  await expect(newest).toHaveAttribute('data-state', 'installed')
  const downloaded = releases.requests()
  expect(downloaded.filter((path) => path === releases.newestArchive)).toHaveLength(1)

  await useBuild(page, releases.newest)
  await expect(newest).toHaveAttribute('data-state', 'used')
  expect(await builds.inUse()).toBe(releases.newest)

  await useBuild(page, releases.recommended)
  await expect(installedRow(page, releases.newest)).toHaveAttribute('data-in-use', 'false')
  expect(await builds.inUse()).toBe(releases.recommended)
  expect(releases.requests()).toEqual(downloaded)
})

test('the notice after a switch names the lost encoder, and Switch back uses the old build', async ({
  page,
  builds,
}) => {
  const { releases } = builds
  const encoder = async () => {
    const answer = await builds.api<{ encoders: Record<string, { state: string }> }>(
      'GET',
      '/system/encoders',
    )
    return answer.encoders[releases.lostEncoder]?.state
  }
  expect(await encoder()).toBe('available')

  await openTools(page)
  await openAvailable(page)
  await availableRow(page, releases.newest).locator('[data-action="install-and-use"]').click()

  const notice = toolsSection(page).locator('[data-field="build-notice"]')
  await expect(notice).toHaveAttribute('data-build-id', releases.newest)
  await expect(notice.locator('[data-field="lost-encoders"] li')).toHaveCount(1)
  await expect(notice.locator(`[data-encoder="${releases.lostEncoder}"]`)).toBeVisible()
  await expect(installedRow(page, releases.newest)).toHaveAttribute('data-in-use', 'true')
  expect(await encoder()).toBe('unavailable')
  const downloaded = releases.requests()

  await notice.locator('[data-action="switch-back"]').click()
  await expect(installedRow(page, releases.recommended)).toHaveAttribute('data-in-use', 'true')
  await expect(notice).toHaveAttribute('data-build-id', releases.recommended)
  await expect(notice.locator('[data-field="lost-encoders"]')).toHaveCount(0)
  expect(await encoder()).toBe('available')
  expect(releases.requests()).toEqual(downloaded)
})

test('with the network off, installed builds switch and the old list says why it is old', async ({
  page,
  builds,
}) => {
  const { releases } = builds
  await builds.install({ id: releases.newest }, false)
  await openTools(page)
  await openAvailable(page)
  await expect(problem(page)).toHaveCount(0)
  await releases.stop()

  await toolsSection(page).locator('[data-action="refresh-releases"]').click()
  await expect(problem(page)).toHaveAttribute('data-code', 'tools.list_offline')
  await expect(problem(page)).toContainText('The list could not be refreshed. This one is from')
  await expect(problem(page)).toContainText('cannot reach the download server')
  await expect(availableRow(page, releases.newest)).toHaveAttribute('data-state', 'installed')
  await expect(toolsSection(page).locator('[data-group="older"]')).toBeVisible()

  await useBuild(page, releases.newest)
  expect(await builds.inUse()).toBe(releases.newest)
  await useBuild(page, releases.recommended)
  expect(await builds.inUse()).toBe(releases.recommended)
})

test('with the network off from the start, the empty list says why, and builds switch', async ({
  page,
  builds,
}) => {
  const { releases } = builds
  await builds.install({ pin: 'compat' }, false)
  await releases.stop()

  await openTools(page)
  await openAvailable(page)
  await expect(problem(page)).toHaveAttribute('data-code', 'tools.list_offline')
  await expect(problem(page)).toContainText('There is no list of the other releases.')
  await expect(problem(page)).toContainText('cannot reach the download server')
  await expect(toolsSection(page).locator('[data-group="offers"] > li')).toHaveCount(2)
  await expect(toolsSection(page).locator('[data-group="newest"]')).toHaveCount(0)
  expect(releases.requests()).not.toContain('/api')

  await useBuild(page, releases.compat)
  expect(await builds.inUse()).toBe(releases.compat)
  await useBuild(page, releases.recommended)
  expect(await builds.inUse()).toBe(releases.recommended)
})

test('a finished job shows the FFmpeg version that made it', async ({ page, builds, request }) => {
  test.slow()
  const { releases } = builds
  await builds.install({ id: releases.newest })

  /** Queues `file` in the app, runs it and gives the job's id. */
  async function encode(file: string): Promise<string> {
    const known = new Set((await readQueue(request)).jobs.map((job) => job.id))
    const own = async () => (await readQueue(request)).jobs.find((job) => !known.has(job.id))
    await goTo(page, 'Workspace')
    await openFile(page, file)
    await choosePreset(page, 'h264-mkv-1080p')
    await page.getByRole('button', { name: 'Add to queue', exact: true }).click()
    await expect.poll(async () => (await own())?.state).toBe('waiting')
    const { id } = (await own())!
    await goTo(page, 'Queue')
    await page.locator(`tr:has([data-job="${id}"]) [data-action="start"]`).click()
    await expect.poll(async () => (await own())?.state, { timeout: 60_000 }).toBe('done')
    return id
  }
  const version = (id: string) => page.locator(`tr:has([data-job="${id}"]) [data-field="ffmpeg"]`)

  await openApp(page)
  const first = await encode('multitrack.mkv')
  await expect(version(first)).toHaveText(`FFmpeg ${releases.newest}`)

  await goToTools(page)
  await useBuild(page, releases.recommended)
  const second = await encode('chapters.mkv')
  await expect(version(second)).toHaveText(`FFmpeg ${releases.recommended}`)
  await expect(version(first)).toHaveText(`FFmpeg ${releases.newest}`)
})

test('the web app refuses an archive that Reframe does not know and says what to do', async ({
  page,
  builds,
}) => {
  const name = basename(builds.unknownArchive)
  await openTools(page)
  await installFromFile(page, name)

  const refusal = toolsSection(page).locator('[data-field="unknown-archive"]')
  await expect(refusal).toContainText(`Reframe does not know ${name}.`)
  await expect(refusal).toContainText('reframe tools install --file ARCHIVE --allow-unknown')
  await expect(refusal).toContainText('REFRAME_FFMPEG')
  await expect(refusal).toContainText('REFRAME_FFPROBE')
  await expect(page.locator('[data-dialog="unknown-archive"]')).toHaveCount(0)
  expect(await builds.installed()).toEqual([builds.releases.recommended])
  expect(await builds.inUse()).toBe(builds.releases.recommended)
})

test.describe('the desktop app', () => {
  test.use({ mode: 'desktop' })

  test('asks before it installs an archive that Reframe does not know', async ({
    page,
    builds,
  }) => {
    const name = basename(builds.unknownArchive)
    const sha256 = createHash('sha256').update(readFileSync(builds.unknownArchive)).digest('hex')
    const id = `file-${sha256.slice(0, 12)}`
    const dialog = page.locator('[data-dialog="unknown-archive"]')

    await openTools(page)
    await installFromFile(page, name)
    await expect(dialog.locator('[data-field="archive-name"]')).toHaveText(name)
    await expect(dialog.locator('[data-field="archive-size"]')).toHaveText(
      `${Math.round(statSync(builds.unknownArchive).size / 1024)} KiB`,
    )
    await expect(dialog.locator('[data-field="archive-sha256"]')).toHaveText(sha256)
    await expect(dialog.locator('[data-field="not-checked"]')).toContainText('has not checked')
    await dialog.locator('[data-action="cancel-unknown"]').click()
    await expect(dialog).toBeHidden()
    expect(await builds.installed()).toEqual([builds.releases.recommended])

    await installFromFile(page, name)
    await dialog.locator('[data-action="install-unknown"]').click()
    await expect(installedRow(page, id)).toHaveAttribute('data-in-use', 'true')
    await expect(installedRow(page, id).locator('[data-field="facts"]')).toContainText(
      'From a file, not checked',
    )
    expect(await builds.inUse()).toBe(id)
  })
})
