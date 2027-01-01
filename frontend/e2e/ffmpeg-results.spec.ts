/**
 * What an install of an FFmpeg build comes to: with a path of Settings in the way, after a look
 * at another view, and when the chosen build is missing. Each test has a server of its own.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { basename } from 'node:path'

import { test as base, type Page } from '@playwright/test'

import { goTo } from './a11y/steps'
import {
  availableRow,
  goToTools,
  installedRow,
  installFromFile,
  openAvailable,
  openBuildApp,
  openPrograms,
  startBuildServer,
  toolsSection,
  type BuildServer,
  type Mode,
} from './support/builds'
import { TOKEN, toolsPath } from './support/servers'
import { expect } from './support/test'

const test = base.extend<{ mode: Mode; builds: BuildServer }>({
  mode: ['desktop', { option: true }],
  builds: async ({ mode }, use) => {
    const builds = await startBuildServer(mode)
    await use(builds)
    await builds.stop()
  },
  baseURL: async ({ builds }, use) => use(builds.url),
})

/** The FFmpeg on the server's `PATH`, which stands for the user's own. */
function ownFfmpeg(): string {
  const env = { ...process.env, ...toolsPath() }
  return execFileSync('which', ['ffmpeg'], { env }).toString().trim()
}

/** Sets a path in Settings to the user's own FFmpeg, and waits until its encoders are known. */
async function overridePath(builds: BuildServer): Promise<void> {
  const value = ownFfmpeg()
  await builds.api('PUT', '/settings', [{ op: 'add', path: '/tools/ffmpeg', value }])
  await builds.api('POST', '/system/tools/rescan')
  await expect
    .poll(async () => {
      const found = await builds.api<{
        detecting: boolean
        ffmpeg: string | null
        encoders: Record<string, { state: string }>
      }>('GET', '/system/encoders')
      const state = found.encoders[builds.releases.lostEncoder]?.state
      return !found.detecting && found.ffmpeg === value && state === 'available'
    })
    .toBe(true)
}

/** Holds the next file install until the returned function lets it go. */
async function holdFileInstall(page: Page): Promise<() => Promise<void>> {
  let release!: () => void
  const held = new Promise<void>((resolve) => (release = resolve))
  let sent!: () => void
  const asked = new Promise<void>((resolve) => (sent = resolve))
  const path = '/api/system/tools/install-file'
  await page.route(
    (url) => url.pathname === path,
    async (route) => {
      sent()
      await held
      await route.continue()
    },
    { times: 1 },
  )
  return async () => {
    await asked
    release()
  }
}

const archiveId = (path: string) =>
  `file-${createHash('sha256').update(readFileSync(path)).digest('hex').slice(0, 12)}`

test('with a path override, Install and use shows the build in use and the lost encoder', async ({
  page,
  builds,
}) => {
  const { releases } = builds
  await overridePath(builds)
  await openBuildApp(page, builds)
  await goToTools(page)
  await openAvailable(page)
  await availableRow(page, releases.newest).locator('[data-action="install-and-use"]').click()

  const notice = toolsSection(page).locator('[data-field="build-notice"]')
  await expect(notice).toContainText('is in use.')
  await expect(notice.locator('[data-field="lost-encoders"] li')).toHaveCount(1)
  await expect(notice.locator(`[data-encoder="${releases.lostEncoder}"]`)).toBeVisible()
  // The path was no build: there is nothing to switch back to.
  await expect(notice.locator('[data-action="switch-back"]')).toHaveCount(0)
  const row = installedRow(page, releases.newest)
  await expect(row.locator('[data-field="status"]')).toHaveText('In use')
  await expect(row.locator('[data-action="use"]')).toHaveCount(0)
  expect(await builds.inUse()).toBe(releases.newest)
})

test('with a path override, Install from file shows the build in use', async ({ page, builds }) => {
  const id = archiveId(builds.unknownArchive)
  await overridePath(builds)
  await openBuildApp(page, builds)
  await goToTools(page)
  await installFromFile(page, basename(builds.unknownArchive))
  await page.locator('[data-dialog="unknown-archive"] [data-action="install-unknown"]').click()

  await expect(toolsSection(page).locator('[data-field="build-notice"]')).toContainText(
    'is in use.',
  )
  await expect(installedRow(page, id).locator('[data-field="status"]')).toHaveText('In use')
  await expect(installedRow(page, id).locator('[data-action="use"]')).toHaveCount(0)
})

test('a path override goes back to the FFmpeg on PATH once a build is chosen', async ({
  page,
  builds,
}) => {
  const { releases } = builds
  await builds.install({ id: releases.newest })
  await openBuildApp(page, builds)
  await goToTools(page)
  const ffmpeg = toolsSection(page).locator('[data-tool="ffmpeg"]')
  await openPrograms(page)
  await ffmpeg.locator('[data-action="set-path"]').click()
  await ffmpeg.locator('[data-field="override"]').fill(ownFfmpeg())
  await ffmpeg.locator('[data-action="test"]').click()

  await expect(ffmpeg.locator('[data-field="origin"]')).toHaveText('Path in the settings')
  await expect(installedRow(page, releases.newest)).toHaveAttribute('data-in-use', 'false')
  expect(await builds.inUse()).toBeNull()
})

test('the question about an unknown archive waits for the return to Settings', async ({
  page,
  builds,
}) => {
  const id = archiveId(builds.unknownArchive)
  await openBuildApp(page, builds)
  await goToTools(page)
  const release = await holdFileInstall(page)
  await installFromFile(page, basename(builds.unknownArchive))
  await goTo(page, 'Workspace')
  // Settings shows the answer itself while it is still open.
  await expect(page.locator('[data-section="tools"]')).toHaveCount(0)
  await release()

  const toast = page.locator('.p-toast-message').filter({ hasText: 'See Settings → Tools.' })
  await expect(toast).toContainText('An FFmpeg archive is waiting for your answer')
  const dialog = page.locator('[data-dialog="unknown-archive"]')
  await expect(dialog).toHaveCount(0)

  await goTo(page, 'Settings')
  await expect(dialog.locator('[data-field="archive-sha256"]')).toBeVisible()
  await dialog.locator('[data-action="install-unknown"]').click()
  await expect(installedRow(page, id)).toHaveAttribute('data-in-use', 'true')
})

test.describe('the web app', () => {
  test.use({ mode: 'web' })

  test('a refusal after leaving Settings says where to look, and is there on return', async ({
    page,
    builds,
  }) => {
    const name = basename(builds.unknownArchive)
    await openBuildApp(page, builds)
    await goToTools(page)
    const release = await holdFileInstall(page)
    await installFromFile(page, name)
    await goTo(page, 'Queue')
    // Settings shows the answer itself while it is still open.
    await expect(page.locator('[data-section="tools"]')).toHaveCount(0)
    await release()

    const toast = page.locator('.p-toast-message').filter({ hasText: 'See Settings → Tools.' })
    await expect(toast).toContainText('FFmpeg was not installed')

    await goTo(page, 'Settings')
    await expect(toolsSection(page).locator('[data-field="unknown-archive"]')).toContainText(
      `Reframe does not know ${name}.`,
    )
  })

  test('the hash that opens the list is gone, so a reload asks for nothing', async ({
    page,
    builds,
  }) => {
    const asked: string[] = []
    page.on('request', (request) => asked.push(new URL(request.url()).pathname))
    const list = '/api/system/tools/releases'
    await openBuildApp(page, builds)
    await page.goto(`${builds.url}/settings#tools-available`)
    const toggle = toolsSection(page).locator('[data-action="toggle-available"]')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(page).toHaveURL(/\/settings$/)
    expect(asked.filter((path) => path === list)).toHaveLength(1)

    await page.reload()
    await expect(toolsSection(page).locator('li[data-build-id]').first()).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(asked.filter((path) => path === list)).toHaveLength(1)
  })

  test('a chosen build that is missing: the first-run screen offers the installed ones', async ({
    page,
    builds,
  }) => {
    const { releases } = builds
    await builds.install({ id: releases.newest })
    const installed = await builds.api<{ id: string; path: string }[]>(
      'GET',
      '/system/tools/installed',
    )
    await rm(installed.find((build) => build.id === releases.newest)!.path, { recursive: true })
    await builds.api('POST', '/system/tools/rescan')

    await page.goto(`${builds.url}/#token=${TOKEN}`)
    const screen = page.locator('[data-screen="first-run"]')
    await screen.getByRole('button', { name: `Use FFmpeg ${releases.recommended}` }).click()
    await expect(screen).toHaveCount(0)
    expect(await builds.inUse()).toBe(releases.recommended)
  })
})
