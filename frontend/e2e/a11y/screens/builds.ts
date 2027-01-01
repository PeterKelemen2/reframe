/**
 * The FFmpeg build manager: what only shows once builds are installed or refused. The screens
 * share a server per mode (`support/builds.ts`); each brings it to the state it needs.
 */
import type { Page } from '@playwright/test'

import { openApp, openFile } from '../../support/app'
import {
  availableRow,
  goToTools,
  installedRow,
  installFromFile,
  openAvailable,
  openBuildApp,
  sharedBuildServer,
  openPrograms,
  toolsSection,
  type BuildServer,
} from '../../support/builds'
import { withBuildMismatch } from '../../support/ffmpeg'
import { expect } from '../../support/test'
import { choosePreset, showTab } from '../steps'
import type { Screen } from '../types'

/**
 * The desktop-mode server with the recommended build in use and no path override. `second`: the
 * newest release is installed too, or is not there.
 */
async function desktopBuilds(second: 'installed' | 'absent'): Promise<BuildServer> {
  const server = await sharedBuildServer('desktop')
  const settings = await server.api<{ tools: { ffmpeg: string | null } }>('GET', '/settings')
  if (settings.tools.ffmpeg !== null) {
    await server.api('PUT', '/settings', [{ op: 'remove', path: '/tools/ffmpeg' }])
    await server.api('POST', '/system/tools/rescan')
  }
  if ((await server.inUse()) !== server.releases.recommended) {
    await server.install({ pin: 'default' })
  }
  const { newest } = server.releases
  const there = (await server.installed()).includes(newest)
  if (second === 'installed' && !there) await server.install({ id: newest }, false)
  if (second === 'absent' && there) {
    await server.api('DELETE', `/system/tools/installed/${newest}`)
  }
  return server
}

/** Sets the path of the ffmpeg in use as the user's own. */
async function ownPath(server: BuildServer): Promise<void> {
  const { tools } = await server.api<{ tools: { ffmpeg: { path: string } } }>('GET', '/system')
  const value = tools.ffmpeg.path
  await server.api('PUT', '/settings', [{ op: 'add', path: '/tools/ffmpeg', value }])
  await server.api('POST', '/system/tools/rescan')
}

async function openTools(page: Page, server: BuildServer): Promise<void> {
  await openBuildApp(page, server)
  await goToTools(page)
}

export const screens: Screen[] = [
  {
    // The list open, older builds too, and a switch that a path of Settings refuses, with its fix.
    id: 'builds-available-refusal',
    console: /status of 409/,
    area: 'shell',
    region: '[data-section="tools"]',
    async setup(page) {
      const server = await desktopBuilds('installed')
      await ownPath(server)
      await openTools(page, server)
      await openAvailable(page)
      await toolsSection(page).locator('[data-action="toggle-older"]').click()
      await expect(availableRow(page, server.releases.older)).toBeVisible()
      await installedRow(page, server.releases.newest).locator('[data-action="use"]').click()
      await expect(toolsSection(page).locator('[data-action="fix"]')).toBeVisible()
    },
  },
  {
    id: 'builds-remove-dialog',
    area: 'shell',
    region: '[data-dialog="remove-build"]',
    async setup(page) {
      const server = await desktopBuilds('installed')
      await openTools(page, server)
      const row = installedRow(page, server.releases.newest)
      await row.locator('[data-action="remove-build"]').click()
      await expect(page.locator('[data-dialog="remove-build"]')).toBeVisible()
    },
  },
  {
    id: 'builds-unknown-question',
    area: 'shell',
    region: '[data-dialog="unknown-archive"]',
    async setup(page) {
      const server = await desktopBuilds('absent')
      await openTools(page, server)
      await installFromFile(page, 'ffmpeg-9.0-essentials_build.zip')
      await expect(page.locator('[data-dialog="unknown-archive"]')).toBeVisible()
    },
  },
  {
    // The notice after a switch, with the encoder that the build does not have.
    id: 'builds-lost-encoders',
    area: 'shell',
    region: '[data-section="tools"]',
    async setup(page) {
      const server = await desktopBuilds('absent')
      await openTools(page, server)
      await openAvailable(page)
      const row = availableRow(page, server.releases.newest)
      await row.locator('[data-action="install-and-use"]').click()
      await expect(toolsSection(page).locator('[data-field="lost-encoders"]')).toBeVisible()
    },
  },
  {
    // One program with a path, and the field for a first path of the other.
    id: 'builds-programs',
    area: 'shell',
    region: '[data-section="tools"]',
    async setup(page) {
      const server = await desktopBuilds('absent')
      await ownPath(server)
      await openTools(page, server)
      await openPrograms(page)
      const ffprobe = toolsSection(page).locator('[data-tool="ffprobe"]')
      await ffprobe.locator('[data-action="set-path"]').click()
      await expect(ffprobe.locator('[data-field="override"]')).toBeFocused()
    },
  },
  {
    id: 'builds-web-refusal',
    area: 'shell',
    region: '[data-section="tools"]',
    async setup(page) {
      const server = await sharedBuildServer('web')
      await openTools(page, server)
      await installFromFile(page, 'ffmpeg-9.0-essentials_build.zip')
      await expect(toolsSection(page).locator('[data-field="unknown-archive"]')).toBeVisible()
    },
  },
  {
    // The builds that NVENC was tried with, under the encoder's banner.
    id: 'video-nvenc-builds',
    // The server has no command for a job with errors.
    console: /status of 422/,
    area: 'shell',
    region: '.encoder-banner',
    async setup(page) {
      await withBuildMismatch(page)
      await openApp(page)
      await openFile(page, 'multitrack.mkv')
      await choosePreset(page, 'h265-nvenc-1080p')
      await showTab(page, 'Video')
      await expect(page.locator('.encoder-banner [data-field="nvenc-builds"]')).toBeVisible()
    },
  },
]
