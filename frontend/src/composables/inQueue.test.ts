import { describe, expect, it } from 'vitest'

import type { JobSettings, QueueJob } from '@/api/types'

import { inQueue, queuedSources, sameSettings, sourceQueued } from './inQueue'

function settings(name: string, extra: Partial<JobSettings> = {}): JobSettings {
  return {
    schema_version: 1,
    source: { path: `/media/${name}.mkv` },
    output: { path: `/output/${name}.mkv`, container: 'mkv' },
    preset_name: 'H.265 MKV 1080p',
    dimensions: { crop: { mode: 'auto', rect: null } },
    ...extra,
  } as JobSettings
}

function job(of: JobSettings, state: QueueJob['state'] = 'waiting'): QueueJob {
  return { id: of.source.path, position: 0, state, settings: of } as QueueJob
}

describe('inQueue', () => {
  it('finds a waiting, running or paused job with the same output and settings', () => {
    for (const state of ['waiting', 'running', 'paused'] as const) {
      expect(inQueue(settings('E01'), [job(settings('E01'), state)])).toBe('same')
    }
  })

  it('ignores jobs that have ended', () => {
    for (const state of ['done', 'failed', 'cancelled', 'interrupted'] as const) {
      expect(inQueue(settings('E01'), [job(settings('E01'), state)])).toBeNull()
    }
  })

  it('says other when the job that writes the output has other settings', () => {
    const queued = job(settings('E01', { preset_name: 'Another' }))
    expect(inQueue(settings('E01'), [queued])).toBe('other')
  })

  it('says other when the output is the source of a queued job', () => {
    const queued = job(settings('E02', { source: { path: '/output/E01.mkv' } } as never))
    expect(inQueue(settings('E01'), [queued])).toBe('other')
  })

  it('prefers the job with the same settings over one with others', () => {
    const other = job(settings('E01', { preset_name: 'Another' }))
    expect(inQueue(settings('E01'), [other, job(settings('E01'))])).toBe('same')
  })

  it('compares the source of an edit in place', () => {
    const inPlace = settings('E01', {
      output: { path: null, edit_in_place: true, container: 'mkv' },
    } as never)
    expect(inQueue(inPlace, [job(inPlace)])).toBe('same')
    expect(inQueue(settings('E01', { output: { path: null } } as never), [])).toBeNull()
  })

  it('finds a Windows output written without case and with either slash', () => {
    const queued = job(settings('E01', { output: { path: 'C:\\Out\\E01.mkv' } } as never))
    const mine = settings('E01', { output: { path: 'c:/out/e01.mkv' } } as never)
    expect(inQueue(mine, [queued])).toBe('other')
  })
})

describe('sameSettings', () => {
  it('leaves out a detected crop, which the editor does not detect', () => {
    const detected = settings('E01', {
      dimensions: { crop: { mode: 'auto', rect: { top: 140, bottom: 140, left: 0, right: 0 } } },
    } as never)
    expect(sameSettings(settings('E01'), detected)).toBe(true)
  })

  it('compares a manual crop', () => {
    const a = settings('E01', {
      dimensions: { crop: { mode: 'manual', rect: { top: 2 } } },
    } as never)
    const b = settings('E01', {
      dimensions: { crop: { mode: 'manual', rect: { top: 4 } } },
    } as never)
    expect(sameSettings(a, b)).toBe(false)
  })

  it('does not depend on the order of the fields', () => {
    const { schema_version, source, ...rest } = settings('E01')
    const reordered = { ...rest, source, schema_version } as JobSettings
    expect(sameSettings(settings('E01'), reordered)).toBe(true)
  })
})

describe('queuedSources', () => {
  it('holds the sources of the jobs that still claim their output', () => {
    const queued = queuedSources([
      job(settings('E01')),
      job(settings('E02'), 'done'),
      job(settings('E03'), 'running'),
    ])
    expect(sourceQueued(queued, '/media/E01.mkv')).toBe(true)
    expect(sourceQueued(queued, '/media/E02.mkv')).toBe(false)
    expect(sourceQueued(queued, '/media/E03.mkv')).toBe(true)
  })
})
