import type { Page } from '@playwright/test'

import type { JobSettings, JobState, QueueJob } from '../../src/api/types'
import { addJobs, openApp, openFile, queueAction, readQueue } from '../support/app'
import { expectNoSidewaysScroll } from '../support/phone'
import { expect, test } from '../support/test'

const LONG_NAME = 'The.Sopranos.S03E02.Proshai.Livushka.1080p.BluRay.REMUX.x264-GROUPNAME'
const NVENC = 'hevc_nvenc is not available: the driver of the graphics card was not found.'

const jobCard = (page: Page, id: string) => page.locator(`.queue-cards [data-job="${id}"]`)

/** The settings of a job for multitrack.mkv, as the app makes them. The job itself is removed. */
async function jobSettings(page: Page): Promise<JobSettings> {
  const known = new Set((await readQueue(page.request)).jobs.map((job) => job.id))
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.locator('.status-bar__add').tap()
  const own = async () => (await readQueue(page.request)).jobs.find((job) => !known.has(job.id))
  await expect.poll(own).toBeDefined()
  const { id, settings } = (await own())!
  await queueAction(page.request, 'delete', `/api/queue/${id}`)
  return settings
}

/** Adds a job for each output name, shows the queue and gives the jobs' ids. */
async function queueOf(
  page: Page,
  names: string[],
  change: (settings: JobSettings) => JobSettings = (settings) => settings,
): Promise<string[]> {
  const settings = await jobSettings(page)
  const known = new Set((await readQueue(page.request)).jobs.map((job) => job.id))
  const jobs = names.map((name) => {
    const path = settings.output!.path!.replace(/[^/]+$/, `${name}.mkv`)
    return change({ ...settings, output: { ...settings.output!, path } })
  })
  await addJobs(page.request, jobs)
  await page.locator('.nav-bar').getByRole('link', { name: 'Queue' }).tap()
  const added = (await readQueue(page.request)).jobs.filter((job) => !known.has(job.id))
  await expect(jobCard(page, added.at(-1)!.id)).toBeVisible()
  return added.map((job) => job.id)
}

/** Slow enough to stay at work for a whole test. */
const slow = (settings: JobSettings): JobSettings => ({
  ...settings,
  video: {
    ...settings.video!,
    encoder: 'libx265',
    preset: 'placebo',
    custom_params: 'pools=1:frame-threads=1',
  },
})

const job = async (page: Page, id: string) =>
  (await readQueue(page.request)).jobs.find((found) => found.id === id)
const stateOf = async (page: Page, id: string) => (await job(page, id))?.state

/** A queue with a job in each state in place of the server's: these states hold still. */
async function showStates(page: Page): Promise<void> {
  const settings = await jobSettings(page)
  const make = (state: JobState, extra: Partial<QueueJob> = {}): QueueJob =>
    ({
      id: state,
      position: 0,
      state,
      settings: {
        ...settings,
        source: { ...settings.source, path: `/media/${LONG_NAME}.mkv` },
        output: { ...settings.output, path: `/out/${LONG_NAME}.mkv` },
      },
      issues: [],
      created_at: '2026-12-22T10:00:00Z',
      ...extra,
    }) as QueueJob
  const jobs = [
    make('running', {
      progress: {
        percent: 42.5,
        fps: 124.3,
        speed: 5.18,
        eta: 5025,
        output_size: 1.23e9,
        step: 1,
        step_count: 3,
        step_kind: 'pass1',
      } as QueueJob['progress'],
    }),
    make('waiting'),
    make('failed', {
      error: `The job has errors: ${NVENC}`,
      issues: [
        {
          severity: 'error',
          code: 'encoder.unavailable',
          path: 'video.encoder',
          message: NVENC,
          fixes: [
            {
              label: 'Use libx265 (closest match in quality and speed)',
              patch: [],
              target: 'job',
            },
          ],
        },
        {
          severity: 'warning',
          code: 'x',
          path: '',
          message: `/media/${LONG_NAME}/${LONG_NAME}.mkv is loud`,
          fixes: [],
        },
      ],
    }),
    make('done', { output_size: 9.1e8 }),
  ]
  await page.route('**/api/queue', async (route) => {
    await route.fulfill({ json: { jobs, processing: false, only: null } })
  })
  await page.reload()
  await page.locator('.nav-bar').getByRole('link', { name: 'Queue' }).tap()
  await expect(page.locator('.queue-cards [data-job]')).toHaveCount(4)
}

const FIELDS: Partial<Record<JobState, string[]>> = {
  running: ['percent', 'step', 'fps', 'speed', 'eta', 'size'],
  waiting: [],
  failed: ['error', 'encoder-fixes'],
  done: ['percent', 'size'],
}
const BUTTONS: Partial<Record<JobState, string[]>> = {
  running: ['Pause', 'Cancel', 'Log'],
  waiting: ['Start', 'Cancel', 'Log'],
  failed: ['Retry', 'Log'],
  done: ['Log'],
}
const MENUS: Partial<Record<JobState, string[]>> = {
  running: ['Move up', 'Move down', 'Edit in the workspace', 'Duplicate'],
  waiting: ['Move up', 'Move down', 'Edit in the workspace', 'Duplicate', 'Remove'],
  failed: ['Move up', 'Move down', 'Edit in the workspace', 'Duplicate', 'Remove'],
  done: ['Edit in the workspace', 'Duplicate', 'Remove'],
}

test('a card in each state shows its data and actions, with no sideways scroll', async ({
  page,
}) => {
  await showStates(page)
  const sizes = [
    [360, 780],
    [412, 839],
    [820, 1180],
    [780, 360],
  ] as const
  for (const [width, height] of sizes) {
    // oxlint-disable eslint/no-await-in-loop -- one size and one card after the other
    await page.setViewportSize({ width, height })
    await expectNoSidewaysScroll(page, `the queue at ${width} px`)
    for (const state of ['running', 'waiting', 'failed', 'done'] as const) {
      const card = jobCard(page, state)
      for (const field of ['state', 'source', 'preset', 'encoder', ...FIELDS[state]!]) {
        await expect(card.locator(`[data-field="${field}"]`), `${state} ${field}`).toBeVisible()
      }
      await expect(card.locator('[data-field="output"]')).toHaveText(`${LONG_NAME}.mkv`)
      const buttons = card.locator('button[data-action]')
      await expect(buttons).toHaveText([...BUTTONS[state]!, ''])
      // One row, each a target for a finger.
      const boxes = await buttons.evaluateAll((found) =>
        found.map((button) => {
          const { top, width: wide, height: high } = button.getBoundingClientRect()
          return { top: Math.round(top), least: Math.min(wide, high) }
        }),
      )
      expect(new Set(boxes.map((box) => box.top)).size, `${state} at ${width} px`).toBe(1)
      expect(Math.min(...boxes.map((box) => box.least))).toBeGreaterThanOrEqual(44)

      await card.locator('[data-action="more"]').tap()
      await expect(page.getByRole('menuitem')).toHaveText(MENUS[state]!)
      await expectNoSidewaysScroll(page, `the menu of the ${state} job at ${width} px`)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('menu')).toHaveCount(0)
      await expect(card.locator('[data-action="more"]')).toBeFocused()
    }
    // oxlint-enable eslint/no-await-in-loop
  }
})

test('a job runs, pauses, resumes and is cancelled from its card', async ({ page }) => {
  const [id] = await queueOf(page, ['encode'], slow)
  const card = jobCard(page, id!)
  await card.getByRole('button', { name: 'Start' }).tap()
  await expect(card).toHaveAttribute('data-state', 'running')
  const percent = card.locator('[data-field="percent"]')
  await expect(percent).toHaveText(/^\d/)
  const first = await percent.textContent()
  await expect(percent, 'live progress').not.toHaveText(first!)

  await card.getByRole('button', { name: 'Pause' }).tap()
  await expect(card).toHaveAttribute('data-state', 'paused')
  await expect(card.getByRole('button', { name: 'Resume' })).toBeFocused()
  await card.getByRole('button', { name: 'Resume' }).tap()
  await expect(card).toHaveAttribute('data-state', 'running')

  const cancel = card.getByRole('button', { name: 'Cancel' })
  const question = page.getByRole('alertdialog', { name: 'Cancel this job?' })
  await cancel.tap()
  await expect(question.getByRole('button', { name: 'Keep it' })).toBeFocused()
  await expectNoSidewaysScroll(page, 'the question')
  await question.getByRole('button', { name: 'Keep it' }).tap()
  await expect(question).toHaveCount(0)
  await expect(cancel).toBeFocused()
  expect(await stateOf(page, id!)).toBe('running')

  await cancel.tap()
  await question.getByRole('button', { name: 'Cancel job' }).tap()
  await expect(card).toHaveAttribute('data-state', 'cancelled')
  await expect(card.getByRole('button', { name: 'Retry' })).toBeFocused()
})

test('the question goes away when the job ends, and the job is done', async ({ page }) => {
  const [id] = await queueOf(page, ['ends'])
  const card = jobCard(page, id!)
  await card.getByRole('button', { name: 'Start' }).tap()
  await card.getByRole('button', { name: 'Pause' }).tap()
  await expect(card).toHaveAttribute('data-state', 'paused')
  await card.getByRole('button', { name: 'Cancel' }).tap()
  const question = page.getByRole('alertdialog')
  await expect(question).toBeVisible()
  await queueAction(page.request, 'post', `/api/queue/${id}/resume`)
  await expect(question).toHaveCount(0, { timeout: 60_000 })
  await expect(card).toHaveAttribute('data-state', 'done')
  expect(await stateOf(page, id!)).toBe('done')
  await expect(card.getByRole('button', { name: 'Log' })).toBeFocused()
})

test('the menu moves, duplicates, removes and edits a job', async ({ page }) => {
  const [first, second, third] = await queueOf(page, ['one', 'two', 'three'])
  const more = (id: string) => jobCard(page, id).locator('[data-action="more"]')
  const pick = async (id: string, name: string) => {
    await more(id).tap()
    await page.getByRole('menuitem', { name }).tap()
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  const order = async () => {
    const own = new Set([first, second, third])
    return (await readQueue(page.request)).jobs.map((found) => found.id).filter((id) => own.has(id))
  }

  await pick(third!, 'Move up')
  await expect.poll(order).toEqual([first, third, second])
  await expect(more(third!)).toBeFocused()
  await pick(first!, 'Move down')
  await expect.poll(order).toEqual([third, first, second])
  await expect(more(first!)).toBeFocused()

  await pick(first!, 'Remove')
  await expect(jobCard(page, first!)).toHaveCount(0)
  await expect(more(second!)).toBeFocused()

  // A waiting job is cancelled at once.
  await jobCard(page, third!).getByRole('button', { name: 'Cancel' }).tap()
  await expect(jobCard(page, third!)).toHaveAttribute('data-state', 'cancelled')
  const before = (await readQueue(page.request)).jobs.length
  await pick(third!, 'Duplicate')
  await expect.poll(async () => (await readQueue(page.request)).jobs.length).toBe(before + 1)

  await pick(second!, 'Edit in the workspace')
  await expect(page.locator('.editor-tabs')).toBeVisible()
})

test('an open menu stays at its card when a job above it leaves and when the phone is turned', async ({
  page,
}) => {
  const [first, second] = await queueOf(page, ['above', 'below'])
  const more = jobCard(page, second!).locator('[data-action="more"]')
  await more.tap()
  const menu = page.locator('.job-menu__list')
  await expect(menu).toBeVisible()
  /** From the button's edge to the menu's nearest one. */
  const gap = async () => {
    const [button, list] = [(await more.boundingBox())!, (await menu.boundingBox())!]
    return Math.min(
      Math.abs(list.y - button.y - button.height),
      Math.abs(button.y - list.y - list.height),
    )
  }
  /** How far the menu lies beside its button. */
  const sideways = async () => {
    const [button, list] = [(await more.boundingBox())!, (await menu.boundingBox())!]
    return Math.max(list.x - button.x - button.width, button.x - list.x - list.width, 0)
  }
  expect(await gap()).toBeLessThan(8)
  await queueAction(page.request, 'delete', `/api/queue/${first}`)
  await expect(jobCard(page, first!)).toHaveCount(0)
  await expect(menu).toBeVisible()
  await expect.poll(gap).toBeLessThan(8)

  // PrimeVue closes an open menu on a resize, but not on a touch screen.
  await page.setViewportSize({ width: 780, height: 360 })
  await expect(menu).toBeVisible()
  await expect(menu).toBeInViewport({ ratio: 1 })
  await expect.poll(sideways).toBeLessThan(8)
})

test('the focus stays on the job when a turn swaps the cards for the table', async ({ page }) => {
  const [id] = await queueOf(page, ['turned'])
  await jobCard(page, id!).getByRole('button', { name: 'Log' }).focus()
  await page.setViewportSize({ width: 1200, height: 820 })
  const row = page.locator(`.queue-table [data-job="${id}"]`)
  await expect(row.locator('[data-action="log"]')).toBeFocused()
  await page.setViewportSize({ width: 820, height: 1200 })
  await expect(jobCard(page, id!).locator('[data-action="log"]')).toBeFocused()
})
