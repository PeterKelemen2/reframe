/* oxlint-disable eslint/no-await-in-loop -- one page, one step after the other */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { expect, type Page, type Request, type TestInfo } from '@playwright/test'

import { preparePage } from '../a11y/gate'
import { DARK_MODE_CLASS } from '../../src/styles/theme'
import { readTasks } from '../support/app'
import { watchConsole } from '../support/console'
import { sidewaysFindings } from '../support/phone'
import type { Shot } from './catalogue'
import { PANELS_GLOBAL, type PanelsApi } from './panelsApi'
import { FOLDER, pictureName, picturePath } from './records'
import type { PictureRecord, Status, Theme } from './types'

// Loaded at run time and never followed by this program's type check: it needs the DOM library.
const PANELS_MODULE = './page/panels'

/** What the pictures say the time is. Timers go on. */
const NOW = '2026-12-21T18:30:00Z'
/** The components on a phone, the longest page, have over 10,000 px. Chromium draws up to 16,384. */
const HIGHEST = 14_000
/** At most one for each panel. */
const ROUNDS = 12
/** Crop detection and a clip's frames take seconds on a busy computer. */
const QUIET_LIMIT = 60_000

/**
 * How much a pixel may differ, 0 to 1. Playwright's 0.2 lets a navy button turn blue; edges that are
 * drawn differently pass with this one too.
 */
const THRESHOLD = 0.05

const requests = new WeakMap<Page, Set<Request>>()

/** Over the page, and closed by a resize or by scrolling what is below. */
const MENUS = '.p-popover, .p-menu-overlay, .p-contextmenu, .p-select-overlay'
const DIALOGS = '.p-dialog, .p-drawer'

/** The part of a record that the picture gives. */
export type Taken = Pick<PictureRecord, 'theme' | 'status' | 'width' | 'height' | 'cut'>

async function panels<K extends keyof PanelsApi>(
  page: Page,
  name: K,
  ...args: Parameters<PanelsApi[K]>
): Promise<Awaited<ReturnType<PanelsApi[K]>>> {
  const result: unknown = await page.evaluate(
    ({ global, name: wanted, args: given }) => {
      const api = Reflect.get(globalThis, global) as Record<string, unknown> | undefined
      const fn = api?.[wanted]
      if (typeof fn !== 'function') throw new Error('page/panels.ts is not installed')
      return (fn as (...a: unknown[]) => unknown)(...given)
    },
    { global: PANELS_GLOBAL, name, args },
  )
  return result as Awaited<ReturnType<PanelsApi[K]>>
}

/** Answers with a time of the server's clock, which is the real one. */
const TIMED = /\/api\/system\/(encoders|tools\/releases)(\?|$)/
const TIMES = new Set(['checked_at', 'fetched_at'])

/** Sets the times in an answer to that of the pictures. */
function atFixedTime(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(atFixedTime)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [
      key,
      TIMES.has(key) && inner !== null ? NOW : atFixedTime(inner),
    ]),
  )
}

/** Prepares a page for a picture, before its first `goto`; gives the console's messages. */
export async function prepareShot(page: Page): Promise<readonly string[]> {
  const { installPanels } = (await import(PANELS_MODULE)) as { installPanels: () => void }
  await page.addInitScript(installPanels)
  await preparePage(page)
  await page.clock.setFixedTime(new Date(NOW))
  await page.route(TIMED, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: atFixedTime(await response.json()) })
  })
  // How much is in it depends on the screens before.
  await page.route('**/api/preview/cache', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { size: 1_258_291 } })
      : route.continue(),
  )
  const pending = new Set<Request>()
  requests.set(page, pending)
  page.on('request', (request) => {
    // A video is read for as long as it plays.
    if (request.resourceType() !== 'media') pending.add(request)
  })
  page.on('requestfinished', (request) => pending.delete(request))
  page.on('requestfailed', (request) => pending.delete(request))
  return watchConsole(page)
}

async function serverTasks(page: Page): Promise<string[]> {
  return (await readTasks(page.request))
    .filter((task) => task.state === 'queued' || task.state === 'running')
    .map((task) => task.kind)
}

/** Waits until no request and no task of the server is under way and the page keeps its layout. */
export async function quiet(page: Page): Promise<void> {
  const pending = requests.get(page)!
  const end = Date.now() + QUIET_LIMIT
  let last = ''
  let still = 0
  while (still < 3) {
    if (Date.now() > end) {
      const waiting = [...pending].map((request) => request.url())
      throw new Error(`The screen is still loading: ${[...waiting, ...(await serverTasks(page))]}`)
    }
    await page.waitForTimeout(100)
    const layout = await panels(page, 'layout')
    const busy = pending.size > 0 || layout !== last || (await serverTasks(page)).length > 0
    still = busy ? 0 : still + 1
    last = layout
  }
}

/** Makes the window higher until nothing in `scope` is cut; whether something still is. */
export async function growWindow(page: Page, scope: string | null): Promise<boolean> {
  const size = page.viewportSize()!
  let { height } = size
  for (let round = 0; round < ROUNDS; round += 1) {
    const hidden = await panels(page, 'hidden', scope)
    if (hidden === 0) return false
    if (height === HIGHEST) return true
    height = Math.min(HIGHEST, height + hidden)
    await page.setViewportSize({ width: size.width, height })
    await panels(page, 'settled')
  }
  return (await panels(page, 'hidden', scope)) > 0
}

/** The same picture twice in a row. */
export async function stillPicture(page: Page, region?: string): Promise<Buffer> {
  const target = region === undefined ? page : page.locator(region)
  const take = () => target.screenshot({ animations: 'disabled', caret: 'hide', scale: 'css' })
  let last = await take()
  for (let round = 0; round < 6; round += 1) {
    await page.waitForTimeout(150)
    const next = await take()
    if (next.equals(last)) return next
    last = next
  }
  throw new Error('The screen does not hold still: six pictures, each different from the last')
}

async function useTheme(page: Page, theme: Theme): Promise<void> {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' })
  const dark = new RegExp(`\\b${DARK_MODE_CLASS}\\b`)
  const html = expect(page.locator('html'))
  await (theme === 'dark' ? html : html.not).toHaveClass(dark)
}

/** Off everything. A tap's own hover can come late, after a first move of the pointer. */
async function leavePointer(page: Page): Promise<void> {
  for (let round = 0; round < 20; round += 1) {
    await page.mouse.move(1, 1)
    await page.mouse.move(0, 0)
    await panels(page, 'settled')
    if (!(await panels(page, 'hovered'))) return
  }
}

/** Brings the open screen to the state of its picture; whether the picture will be cut. */
export async function arrange(page: Page, shot: Shot): Promise<boolean> {
  if (shot.pointer !== 'keep') await leavePointer(page)
  if (!shot.busy) await quiet(page)
  await panels(page, 'settled')
  const overlays = page.locator(`${MENUS}, ${DIALOGS}`)
  const open = await overlays.count()

  const menu = (await page.locator(MENUS).count()) > 0
  const frame = shot.frame ?? (menu ? 'window' : 'whole')
  let cut = false
  if (frame !== 'window') cut = await growWindow(page, open > 0 ? DIALOGS : null)

  if (shot.scroll !== 'keep') await panels(page, 'scroll', shot.scroll ?? null)
  if (!shot.busy) await quiet(page)
  await panels(page, 'settled')
  if ((await overlays.count()) !== open) {
    await shot.reopen?.(page)
    await panels(page, 'settled')
  }
  if (shot.pointer !== 'keep') await leavePointer(page)
  await expect(overlays, 'the menu or dialog closed when its page was scrolled').toHaveCount(open)
  return cut
}

/** Compares with the kept picture, which stays as it is; notes a change as a soft failure. */
export function compareWithBefore(
  info: TestInfo,
  picture: Buffer,
  record: Pick<PictureRecord, 'id' | 'project' | 'theme'>,
  folder = FOLDER,
): Status {
  const diff = picturePath(folder, 'diff', record)
  rmSync(diff, { force: true })
  const before = picturePath(folder, 'before', record)
  if (!existsSync(before)) return 'new'
  if (picture.equals(readFileSync(before))) return 'same'
  const known = info.errors.length
  expect.soft(picture).toMatchSnapshot(pictureName(record), { threshold: THRESHOLD })
  if (info.errors.length === known) return 'slight'
  const made = info.attachments.findLast((attachment) => attachment.name.endsWith('-diff.png'))
  if (made?.path !== undefined) {
    mkdirSync(dirname(diff), { recursive: true })
    copyFileSync(made.path, diff)
  }
  return 'changed'
}

function sizeOf(png: Buffer): { width: number; height: number } {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) }
}

/** Photographs `shot` in each of `themes`, on a page that `prepareShot` has seen. */
export async function photograph(
  page: Page,
  info: TestInfo,
  shot: Shot,
  themes: readonly Theme[],
  messages: readonly string[],
): Promise<void> {
  await shot.setup(page)
  const cut = await arrange(page, shot)
  const project = info.project.name as PictureRecord['project']
  for (const theme of themes) {
    await useTheme(page, theme)
    await panels(page, 'settled')
    const picture = await stillPicture(page, shot.frame === 'region' ? shot.region : undefined)
    const record = { id: shot.id, project, theme }
    const now = picturePath(FOLDER, 'now', record)
    mkdirSync(dirname(now), { recursive: true })
    writeFileSync(now, picture)
    const status = compareWithBefore(info, picture, record)
    const taken: Taken = { theme, status, cut, ...sizeOf(picture) }
    await info.attach('taken', { body: JSON.stringify(taken), contentType: 'application/json' })
  }
  await checkPage(page, shot, messages)
}

/** Throws what is wrong with the open screen, whatever its picture shows. */
export async function checkPage(
  page: Page,
  shot: Shot,
  messages: readonly string[],
): Promise<void> {
  const problems = [
    ...(await sidewaysFindings(page)).map((finding) => `Sideways: ${finding}`),
    ...new Set(messages.filter((message) => !shot.console?.test(message))),
  ]
  if (problems.length > 0) throw new Error(problems.join('\n'))
}
