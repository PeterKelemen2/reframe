import type { Locator, Page } from '@playwright/test'

import type { JobSettings, JobState, QueueJob } from '../../src/api/types'
import { openApp, openFile, queueAction, readQueue } from './app'
import { isPhone } from './phone'
import { expect } from './test'

export const LONG_NAME = 'The.Sopranos.S03E02.Proshai.Livushka.1080p.BluRay.REMUX.x264-GROUPNAME'
const NVENC = 'hevc_nvenc is not available: the driver of the graphics card was not found.'

async function press(page: Page, target: Locator): Promise<void> {
  await ((await isPhone(page)) ? target.tap() : target.click())
}

/** The settings of a job for multitrack.mkv, as the app makes them. The job itself is removed. */
export async function jobSettings(page: Page): Promise<JobSettings> {
  const known = new Set((await readQueue(page.request)).jobs.map((job) => job.id))
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await press(page, page.locator('.status-bar__add'))
  const own = async () => (await readQueue(page.request)).jobs.find((job) => !known.has(job.id))
  await expect.poll(own).toBeDefined()
  const { id, settings } = (await own())!
  await queueAction(page.request, 'delete', `/api/queue/${id}`)
  return settings
}

/** A queue with a job in each state in place of the server's: these states hold still. */
export async function showStates(page: Page): Promise<void> {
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
  const phone = await isPhone(page)
  const rail = page.locator(phone ? '.nav-bar' : '.nav-rail')
  await press(page, rail.getByRole('link', { name: 'Queue' }))
  // A tablet has the rail and the cards.
  await expect(page.locator('.queue-cards [data-job], .queue-table [data-job]')).toHaveCount(4)
}
