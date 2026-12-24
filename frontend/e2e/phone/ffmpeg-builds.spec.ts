/**
 * The FFmpeg build manager on a 360 px phone: the installed builds, the open list, the notice and
 * the dialogs neither scroll sideways nor have a control that a finger misses.
 */
import { rm } from 'node:fs/promises'

import { test as base, type Page } from '@playwright/test'

import {
  availableRow,
  goToTools,
  installedRow,
  installFromFile,
  openAvailable,
  startBuildServer,
  toolsSection,
  type BuildServer,
  type Mode,
} from '../support/builds'
import { openApp } from '../support/app'
import { expectNoSidewaysScroll } from '../support/phone'
import { TOKEN } from '../support/servers'
import { checkTargets } from '../support/targets'
import { expect } from '../support/test'

const test = base.extend<{ mode: Mode; builds: BuildServer }>({
  mode: ['desktop', { option: true }],
  builds: async ({ mode }, use) => {
    const builds = await startBuildServer(mode)
    await use(builds)
    await builds.stop()
  },
  baseURL: async ({ builds }, use) => use(builds.url),
})

/** The number of lines that `text` takes where it stands in `element`. */
function linesOf(element: unknown, text: string): number {
  const doc = Reflect.get(globalThis, 'document') as {
    createRange(): {
      setStart(node: unknown, offset: number): void
      setEnd(node: unknown, offset: number): void
      getClientRects(): ArrayLike<unknown>
    }
    // 4: the text nodes.
    createTreeWalker(root: unknown, show: 4): { nextNode(): { textContent: string } | null }
  }
  const range = doc.createRange()
  const walker = doc.createTreeWalker(element, 4)
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = node.textContent.indexOf(text)
    if (at < 0) continue
    range.setStart(node, at)
    range.setEnd(node, at + text.length)
    return range.getClientRects().length
  }
  return 0
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  // Nothing is measured while it slides or grows into its place.
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

async function check(page: Page, where: string, region = '[data-section="tools"]'): Promise<void> {
  await expectNoSidewaysScroll(page, where)
  await checkTargets(page, where, region)
}

test('the installed builds, the list, a notice and the dialogs hold', async ({ page, builds }) => {
  test.slow()
  const { releases } = builds
  await openApp(page)
  await goToTools(page)
  await check(page, 'installed builds')

  await openAvailable(page)
  await toolsSection(page).locator('[data-action="toggle-older"]').click()
  await expect(availableRow(page, releases.older)).toBeVisible()
  await check(page, 'the list')

  await availableRow(page, releases.newest).locator('[data-action="install-and-use"]').click()
  await expect(toolsSection(page).locator('[data-field="lost-encoders"]')).toBeVisible()
  await check(page, 'the notice after a switch')

  const remove = page.locator('[data-dialog="remove-build"]')
  await installedRow(page, releases.recommended).locator('[data-action="remove-build"]').click()
  await expect(remove).toBeVisible()
  await check(page, 'the removal dialog', '[data-dialog="remove-build"]')
  await remove.locator('[data-action="cancel-remove"]').click()
  await expect(remove).toBeHidden()

  const unknown = page.locator('[data-dialog="unknown-archive"]')
  await installFromFile(page, 'ffmpeg-9.0-essentials_build.zip')
  await expect(unknown.locator('[data-field="archive-sha256"]')).toBeVisible()
  await check(page, 'the unknown archive dialog', '[data-dialog="unknown-archive"]')
  await unknown.locator('[data-action="cancel-unknown"]').click()
  await expect(unknown).toBeHidden()

  await releases.stop()
  await toolsSection(page).locator('[data-action="refresh-releases"]').click()
  await expect(toolsSection(page).locator('[data-field="list-problem"]')).toBeVisible()
  await check(page, 'an old list with its reason')
})

test('a switch that a path refuses, with its fix, holds', async ({ page, builds }) => {
  await builds.install({ id: builds.releases.newest }, false)
  const { tools } = await builds.api<{ tools: { ffmpeg: { path: string } } }>('GET', '/system')
  const value = tools.ffmpeg.path
  await builds.api('PUT', '/settings', [{ op: 'add', path: '/tools/ffmpeg', value }])
  await builds.api('POST', '/system/tools/rescan')

  await openApp(page)
  await goToTools(page)
  await installedRow(page, builds.releases.newest).locator('[data-action="use"]').click()
  await expect(toolsSection(page).locator('[data-action="fix"]')).toBeVisible()
  await check(page, 'a refused switch')
})

test.describe('the web app', () => {
  test.use({ mode: 'web' })

  test('the refusal of an unknown archive holds', async ({ page, builds }) => {
    await openApp(page)
    await goToTools(page)
    await installFromFile(page, 'ffmpeg-9.0-essentials_build.zip')
    const refusal = toolsSection(page).locator('[data-field="unknown-archive"]')
    await expect(refusal).toBeVisible()
    expect(await builds.installed()).toHaveLength(1)
    await check(page, 'the web refusal')
    // The options of the command do not break at their hyphens.
    const command = refusal.locator('code').first()
    for (const option of ['--file', '--allow-unknown']) {
      // oxlint-disable-next-line no-await-in-loop
      expect(await command.evaluate(linesOf, option), option).toBe(1)
    }
  })

  test('the first-run screen of a missing chosen build holds', async ({ page, builds }) => {
    const { releases } = builds
    await builds.install({ id: releases.newest })
    const installed = await builds.api<{ id: string; path: string }[]>(
      'GET',
      '/system/tools/installed',
    )
    await rm(installed.find((build) => build.id === releases.newest)!.path, { recursive: true })
    await builds.api('POST', '/system/tools/rescan')
    await page.goto(`${builds.url}/#token=${TOKEN}`)
    await expect(page.locator('[data-action="use-build"]')).toBeVisible()
    await check(page, 'the first-run screen', '[data-screen="first-run"]')
  })
})
