import { expect, type APIRequestContext, type Locator, type Page } from '@playwright/test'

import type {
  AppSettings,
  JobSettings,
  JsonPatchOp,
  MediaSource,
  QueueJob,
  TaskInfo,
} from '../../src/api/types'
import { showPart } from './phone'
import { TOKEN } from './servers'

const AUTH = { Authorization: `Bearer ${TOKEN}` }

/**
 * How long *Add group to queue* may take: it detects the crop of each file first, one FFmpeg
 * run per sample frame, and the servers of the three browsers share the machine.
 */
export const CROP_DETECTION = 120_000

/** Opens the app with the run's token in the address fragment and waits for the workspace. */
export async function openApp(page: Page): Promise<void> {
  await page.goto(`/#token=${TOKEN}`)
  // Not the sources: a phone shows one part of the workspace, and a second call keeps the part.
  await expect(page.locator('.workspace__header')).toBeVisible()
}

/**
 * Opens a file through `Ctrl+O` and the file browser, and waits for its job. The file is in the
 * media root, or in the root named `root` (`output` for an `--output-fixtures` file).
 */
export async function openFile(page: Page, name: string, root?: string): Promise<void> {
  await page.keyboard.press('ControlOrMeta+O')
  const dialog = page.locator('.file-browser-dialog')
  await expect(dialog).toBeVisible()
  if (root !== undefined) {
    const named = page.locator('.file-browser__root-name').getByText(root, { exact: true })
    await dialog.locator('[data-role="root"]', { has: named }).first().click()
  }
  await dialog.locator(`.file-browser__entry[data-name="${name}"]`).click()
  await dialog.locator('[data-action="confirm"]').click()
  await expect(dialog).toBeHidden()
  // The picker is enabled once the editor has the source's job.
  await expect(page.locator('.preset-picker__trigger')).toBeEnabled()
  await showPart(page, 'edit')
}

/**
 * Opens a fold or a drop-down by its `aria-expanded` toggle. A tab that has just opened can still
 * grow above the toggle as its data comes, and a click in that moment lands beside it: then it
 * clicks again.
 */
export async function expand(toggle: Locator): Promise<void> {
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 1000 })
  }).toPass()
}

/** Opens the Video tab's command drawer unless it is open, and gives its command. */
export async function openCommand(page: Page): Promise<Locator> {
  await expand(page.getByRole('button', { name: 'FFmpeg command' }))
  return page.getByLabel('The FFmpeg command of this job')
}

/**
 * Waits until a value of one of the app's Pinia stores equals `expected` (`path`: `presetId`,
 * `job.video.encoder`). For waiting on state only; the flows act through the UI.
 */
/** Opens the Output card's *Template and name source*, which is folded until the user opens it. */
export async function openNaming(output: Locator): Promise<void> {
  await expand(output.getByRole('button', { name: 'Template and name source' }))
}

export async function waitForStore(
  page: Page,
  store: string,
  path: string,
  expected: string | number | boolean | null,
): Promise<void> {
  const read = () =>
    // A function, not a string: the app's CSP forbids the eval a string would need.
    page.evaluate(
      (wanted) => {
        // This file is type-checked without the DOM library.
        const doc = Reflect.get(globalThis, 'document') as { querySelector(s: string): unknown }
        const pinia = ['__vue_app__', 'config', 'globalProperties', '$pinia', '_s']
        let value = doc.querySelector('#app')
        for (const key of [...pinia, wanted.store, ...wanted.path.split('.')]) {
          if (value instanceof Map) value = value.get(key)
          else if (typeof value === 'object' && value !== null) value = Reflect.get(value, key)
          else return undefined
        }
        return value
      },
      { store, path },
    )
  await expect.poll(read, { message: `${store}.${path}` }).toBe(expected)
}

export interface QueueSnapshot {
  jobs: QueueJob[]
  processing: boolean
}

/** The server's queue, read with the run's token. */
export async function readQueue(request: APIRequestContext): Promise<QueueSnapshot> {
  const answer = await request.get('/api/queue', { headers: AUTH })
  expect(answer.ok()).toBe(true)
  return (await answer.json()) as QueueSnapshot
}

/**
 * Adds `jobs` through the API, past the app's own check: a job whose output a waiting job
 * writes goes in as failed.
 */
export async function addJobs(request: APIRequestContext, jobs: JobSettings[]): Promise<void> {
  const answer = await request.post('/api/queue', { headers: AUTH, data: { jobs } })
  expect(answer.ok()).toBe(true)
}

/** The server's first media root: the folder the fixtures were copied into. */
export async function mediaRoot(request: APIRequestContext): Promise<string> {
  const answer = await request.get('/api/fs/roots', { headers: AUTH })
  expect(answer.ok()).toBe(true)
  const { roots } = (await answer.json()) as { roots: { path: string; kind: string }[] }
  const media = roots.find((root) => root.kind === 'media')
  expect(media, 'a media root').toBeDefined()
  return media!.path
}

/** The server's background tasks, or those of one kind, read with the run's token. */
export async function readTasks(request: APIRequestContext, kind?: string): Promise<TaskInfo[]> {
  const answer = await request.get('/api/tasks', {
    headers: AUTH,
    params: kind === undefined ? {} : { kind },
  })
  expect(answer.ok()).toBe(true)
  return (await answer.json()) as TaskInfo[]
}

/** The server's settings, read with the run's token. */
export async function readSettings(request: APIRequestContext): Promise<AppSettings> {
  const answer = await request.get('/api/settings', { headers: AUTH })
  expect(answer.ok()).toBe(true)
  return (await answer.json()) as AppSettings
}

/** Changes the server's settings and checks the answer. */
export async function changeSettings(
  request: APIRequestContext,
  ops: JsonPatchOp[],
): Promise<void> {
  const answer = await request.put('/api/settings', { headers: AUTH, data: ops })
  expect(answer.ok(), `PUT /api/settings: ${answer.status()}`).toBe(true)
}

/** Probes a file through the server and gives what the server read from it. */
export async function probeFile(request: APIRequestContext, path: string): Promise<MediaSource> {
  const accepted = await request.post('/api/sources', {
    headers: AUTH,
    data: { paths: [path], recursive: false },
  })
  expect(accepted.ok(), `POST /api/sources: ${accepted.status()}`).toBe(true)
  const { task_id: taskId } = (await accepted.json()) as { task_id: string }
  const task = async (): Promise<TaskInfo> => {
    const answer = await request.get(`/api/tasks/${taskId}`, { headers: AUTH })
    expect(answer.ok()).toBe(true)
    return (await answer.json()) as TaskInfo
  }
  await expect
    .poll(async () => (await task()).state, { message: `probe of ${path}` })
    .not.toMatch(/^(queued|running)$/)
  const ended = await task()
  expect(ended.state, ended.error ?? undefined).toBe('done')
  const summary = ended.result as { sources: { id: string; path: string }[] }
  const id = summary.sources.find((source) => source.path === path)?.id
  expect(id, `a source for ${path}`).toBeDefined()
  const answer = await request.get(`/api/sources/${id}`, { headers: AUTH })
  expect(answer.ok()).toBe(true)
  return (await answer.json()) as MediaSource
}

/** Sends a queue action and checks its answer. */
export async function queueAction(
  request: APIRequestContext,
  method: 'post' | 'delete',
  path: string,
): Promise<void> {
  const answer = await request[method](path, { headers: AUTH })
  expect(answer.ok(), `${method.toUpperCase()} ${path}: ${answer.status()}`).toBe(true)
}
