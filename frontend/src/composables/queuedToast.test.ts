import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'

import type { JobSettings, QueueJob } from '@/api/types'

import { notQueued, QUEUED_LIFE, queuedToast } from './queuedToast'

function job(
  name: string,
  extra: Partial<QueueJob> = {},
  settings: Partial<JobSettings> = {},
): QueueJob {
  return {
    id: name,
    position: 0,
    state: 'waiting',
    created_at: '2026-11-01T10:00:00Z',
    settings: {
      schema_version: 1,
      source: { path: `/media/${name}.mkv` },
      output: { path: `/output/Show/${name}.mkv` },
      preset_name: 'H.265 MKV 1080p',
      ...settings,
    } as JobSettings,
    ...extra,
  } as QueueJob
}

const claimed = {
  state: 'failed',
  error: 'The job has errors: E01.mkv is also the output of a job that is waiting in the queue',
  issues: [{ severity: 'error', code: 'queue.output_claimed', path: 'output.path', message: 'x' }],
} as Partial<QueueJob>

beforeEach(() => setActivePinia(createPinia()))

describe('queuedToast', () => {
  it('counts the episodes and names their preset and folder, with Start now, Open queue and Undo', () => {
    const jobs = ['E01', 'E02', 'E03'].map((name) => job(name))
    expect(queuedToast(jobs, 'episodes')).toEqual({
      severity: 'success',
      summary: '3 episodes queued',
      detail: 'H.265 MKV 1080p',
      path: '/output/Show',
      actions: ['start', 'openQueue', 'undo'],
      jobs: jobs.map((queued) => queued.id),
      life: QUEUED_LIFE,
    })
  })

  it('names one job by its output file', () => {
    expect(queuedToast([job('E02')], 'episodes')).toMatchObject({
      summary: 'Queued · E02.mkv',
      path: '/output/Show',
    })
    expect(queuedToast([job('a'), job('b')], 'files').summary).toBe('2 files queued')
  })

  it('leaves out a preset or a folder that the jobs do not share', () => {
    const toast = queuedToast(
      [
        job('a'),
        job('b', {}, { preset_name: null, output: { path: '/elsewhere/b.mkv' } as never }),
      ],
      'files',
    )
    expect(toast.detail).toBeUndefined()
    expect(toast.path).toBeUndefined()
  })
})

describe('notQueued', () => {
  it('says once that every job failed for one reason', () => {
    const failed = Array.from({ length: 12 }, (_, n) => job(`E${n + 1}`, claimed))
    expect(notQueued(failed, 'episodes', 3)).toEqual({
      summary: '12 episodes not queued: already in the queue',
      lines: [],
    })
  })

  it('says how many went in, then one line per reason, counting the jobs past the limit', () => {
    const added = [
      job('E01', { state: 'failed', error: 'No disk space' }),
      job('E02', claimed),
      job('E03', claimed),
      job('E04', { state: 'failed', error: 'Encoder gone' }),
      job('E05', { state: 'failed', error: 'Other' }),
      job('E06', { state: 'failed' }),
      job('E07'),
    ]
    expect(notQueued(added, 'episodes', 3)).toEqual({
      summary: '1 of 7 episodes queued',
      lines: [
        'E01.mkv: No disk space',
        '2 episodes not queued: already in the queue',
        'E04.mkv: Encoder gone',
        '… and 2 more: the queue lists them as failed.',
      ],
    })
  })

  it('says when none went in for reasons of their own', () => {
    const added = [
      job('a', { state: 'failed', error: 'One' }),
      job('b', { state: 'failed', error: 'Two' }),
    ]
    expect(notQueued(added, 'files', 3)).toEqual({
      summary: 'None of the 2 files were queued',
      lines: ['a.mkv: One', 'b.mkv: Two'],
    })
    expect(notQueued([job('a', claimed)], 'episodes', 3)).toEqual({
      summary: 'The episode was not queued',
      lines: ['a.mkv: already in the queue'],
    })
  })

  it('counts the files left out before the add with the jobs the queue added as failed', () => {
    const skipped = ['E01', 'E02'].map((name) => ({
      name: `${name}.mkv`,
      reason: 'already in the queue',
    }))
    expect(notQueued([job('E03', claimed), job('E04')], 'episodes', 3, skipped)).toEqual({
      summary: '1 of 4 episodes queued',
      lines: ['3 episodes not queued: already in the queue'],
    })
    expect(notQueued([], 'episodes', 3, skipped)).toEqual({
      summary: '2 episodes not queued: already in the queue',
      lines: [],
    })
  })
})
