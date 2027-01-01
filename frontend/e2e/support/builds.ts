/**
 * A server of its own for the tests of the FFmpeg builds: it installs and switches builds, which
 * the project's shared server cannot (`REFRAME_FFMPEG` decides there). Its releases and pinned
 * builds come from a local release server (`reframe_testing.e2e_releases`), whose programs are
 * fakes that print each build's version and pass everything else to the real FFmpeg.
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

import type { Locator, Page } from '@playwright/test'

import type { TaskInfo } from '../../src/api/types'
import { goTo } from '../a11y/steps'
import { TOKEN, toolsPath } from './servers'
import { expect } from './test'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
// The server's own stop takes up to 10 s.
const STOP_TIMEOUT = 20_000

export type Mode = 'web' | 'desktop'

/** What `e2e_releases` prints: its addresses and files, and the ids of its builds. */
interface Ready {
  api: string
  manifest: string
  archive: string
  log: string
  recommended: string
  compat: string
  newest: string
  older: string
  newestArchive: string
  lostEncoder: string
}

export interface Releases extends Ready {
  /** The paths asked of the release server so far (`/api` is the list). */
  requests(): string[]
  /** The network is off: the release server has stopped. */
  stop(): Promise<void>
}

export interface BuildServer {
  url: string
  releases: Releases
  /** The media folder: the file browser starts there. */
  media: string
  /** A copy of the archive that no list knows, in the media folder. */
  unknownArchive: string
  api<T>(method: string, path: string, body?: unknown): Promise<T>
  /** Downloads and installs a build through the API: a pin by its name, or a release by id. */
  install(build: { pin: 'default' | 'compat' } | { id: string }, use?: boolean): Promise<void>
  /** The id of the installed build in use. */
  inUse(): Promise<string | null>
  /** The ids of the installed builds. */
  installed(): Promise<string[]>
  stop(): Promise<void>
}

async function freePort(): Promise<number> {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

/** Runs `uv run python` and gives the child once it prints a JSON line that has `key`. */
function start<T>(
  args: string[],
  cwd: string,
  key: keyof T & string,
): Promise<{ child: ChildProcess; line: T }> {
  const child = spawn('uv', ['run', 'python', ...args], {
    cwd,
    env: { ...process.env, ...toolsPath() },
  })
  let errors = ''
  child.stderr.on('data', (chunk: Buffer) => (errors = (errors + chunk.toString()).slice(-4000)))
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code) => reject(new Error(`${args[0]} ended (${code}):\n${errors}`)))
    createInterface({ input: child.stdout }).on('line', (text) => {
      if (!text.startsWith('{')) return
      const line = JSON.parse(text) as T
      // The server prints JSON lines of its own.
      if (typeof line === 'object' && line !== null && key in line) resolve({ child, line })
    })
  })
}

async function end(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return
  const gone = once(child, 'exit')
  child.kill('SIGTERM')
  const timer = setTimeout(() => child.kill('SIGKILL'), STOP_TIMEOUT)
  await gone
  clearTimeout(timer)
}

async function startReleases(work: string): Promise<Releases> {
  const { child, line } = await start<Ready>(
    ['-m', 'reframe_testing.e2e_releases', '--work', work],
    join(ROOT, 'testing'),
    'api',
  )
  return {
    ...line,
    requests: () => readFileSync(line.log, 'utf8').split('\n').filter(Boolean),
    stop: () => end(child),
  }
}

/**
 * A server in `mode` with the recommended build installed and in use. A desktop-mode server gets
 * the built web page from the test's launcher, where the desktop shell has its own copy.
 * `folder`: where its files go, a new one without it; what is there is removed.
 */
export async function startBuildServer(mode: Mode = 'web', folder?: string): Promise<BuildServer> {
  const work = folder ?? (await mkdtemp(join(tmpdir(), 'reframe-e2e-builds-')))
  if (folder !== undefined) {
    await rm(folder, { recursive: true, force: true })
    await mkdir(folder)
  }
  let releases: Releases | null = null
  let server: ChildProcess | null = null
  const stop = async (): Promise<void> => {
    if (server !== null) await end(server)
    await releases?.stop()
    await rm(work, { recursive: true, force: true })
  }
  try {
    releases = await startReleases(work)
    const port = await freePort()
    const started = await start<{ media: string }>(
      [
        join(ROOT, 'scripts/dev-server.py'),
        '--port',
        String(port),
        '--token',
        TOKEN,
        '--mode',
        mode,
        '--fixtures',
        'multitrack,chapters',
        '--releases-url',
        releases.api,
        '--manifest',
        releases.manifest,
        ...(folder === undefined ? [] : ['--home', join(folder, 'home')]),
      ],
      ROOT,
      'media',
    )
    server = started.child
    const { media } = started.line
    const unknownArchive = join(media, basename(releases.archive))
    await copyFile(releases.archive, unknownArchive)
    const built = buildServer(`http://127.0.0.1:${port}`, releases, { media, unknownArchive, stop })
    await built.install({ pin: 'default' })
    return built
  } catch (error) {
    await stop()
    throw error
  }
}

function buildServer(
  url: string,
  releases: Releases,
  rest: Pick<BuildServer, 'media' | 'unknownArchive' | 'stop'>,
): BuildServer {
  async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
    const answer = await fetch(`${url}/api${path}`, {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    expect(answer.ok, `${method} ${path}: ${answer.status}`).toBe(true)
    const text = await answer.text()
    return (text === '' ? null : JSON.parse(text)) as T
  }

  async function finished(taskId: string): Promise<TaskInfo> {
    const read = () => api<TaskInfo>('GET', `/tasks/${taskId}`)
    await expect
      .poll(async () => (await read()).state, { timeout: 60_000 })
      .not.toMatch(/^(queued|running)$/)
    return read()
  }

  return {
    url,
    releases,
    ...rest,
    api,
    async install(build, use = true) {
      const [path, body] =
        'pin' in build
          ? ['/system/tools/fetch', { build: build.pin, use }]
          : ['/system/tools/install', { id: build.id, use }]
      const { task_id } = await api<{ task_id: string }>('POST', path, body)
      const task = await finished(task_id)
      expect(task.state, task.error ?? undefined).toBe('done')
    },
    async inUse() {
      const info = await api<{ tools: { ffmpeg: { build_id: string | null } } }>('GET', '/system')
      return info.tools.ffmpeg.build_id
    },
    async installed() {
      const builds = await api<{ id: string }[]>('GET', '/system/tools/installed')
      return builds.map((build) => build.id)
    },
  }
}

/** Opens the app at a build server, which is not the test's `baseURL`. */
export async function openBuildApp(page: Page, server: BuildServer): Promise<void> {
  await page.goto(`${server.url}/#token=${TOKEN}`)
  await expect(page.locator('.workspace__header')).toBeVisible()
}

export const toolsSection = (page: Page): Locator => page.locator('[data-section="tools"]')

export const installedRow = (page: Page, id: string): Locator =>
  toolsSection(page).locator(`li[data-build-id="${id}"]`)

export const availableRow = (page: Page, id: string): Locator =>
  toolsSection(page).locator(`[data-available-id="${id}"]`)

/** From the open app to Settings → Tools, once the installed builds are listed. */
export async function goToTools(page: Page): Promise<void> {
  await goTo(page, 'Settings')
  await page.locator('[data-section-link="tools"]').click()
  await expect(toolsSection(page).locator('li[data-build-id]').first()).toBeVisible()
}

/** Unfolds *Programs in use*. */
export async function openPrograms(page: Page): Promise<void> {
  const toggle = toolsSection(page).locator('[data-action="toggle-programs"]')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
}

/** Opens the list of the available builds and waits until it is read. */
export async function openAvailable(page: Page): Promise<void> {
  const toggle = toolsSection(page).locator('[data-action="toggle-available"]')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(toolsSection(page).locator('[data-group="offers"] > li').first()).toBeVisible()
  await expect(toolsSection(page).locator('[data-action="refresh-releases"]')).toBeEnabled()
}

/** Switches to an installed build with its *Use*. */
export async function useBuild(page: Page, id: string): Promise<void> {
  await installedRow(page, id).locator('[data-action="use"]').click()
  await expect(installedRow(page, id)).toHaveAttribute('data-in-use', 'true')
}

/** *Install from file* with `name` from the media folder, through the server's file browser. */
export async function installFromFile(page: Page, name: string): Promise<void> {
  await toolsSection(page).locator('[data-action="install-file"]').click()
  const dialog = page.locator('.file-browser-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator(`.file-browser__entry[data-name="${name}"]`).click()
  await dialog.locator('[data-action="confirm"]').click()
}

const shared = new Map<Mode, Promise<BuildServer>>()
let sharedFolder: string | undefined

/** For pictures, which show the paths: the shared servers' folders are `prefix` and the mode. */
export function keepSharedBuildServersIn(prefix: string): void {
  sharedFolder = prefix
}

/** One server per mode for the screens of the accessibility gate, started by the first one. */
export function sharedBuildServer(mode: Mode): Promise<BuildServer> {
  let server = shared.get(mode)
  if (server === undefined) {
    server = startBuildServer(mode, sharedFolder && `${sharedFolder}${mode}`)
    shared.set(mode, server)
  }
  return server
}

export async function stopSharedBuildServers(): Promise<void> {
  const started = [...shared.values()]
  shared.clear()
  await Promise.all(started.map(async (server) => (await server).stop()))
}
