import type { JobSettings, QueueJob } from '@/api/types'

/** States in which a job holds its output: the queue adds another job that writes it as failed. */
const CLAIMING: ReadonlySet<QueueJob['state']> = new Set(['waiting', 'running', 'paused'])

/**
 * A job's place in the queue: `same` when a waiting, running or paused job writes its output with
 * the same settings, `other` when such a job writes or reads its output with other settings.
 */
export type InQueue = 'same' | 'other'

/** Windows paths compare without case, as the server's file keys do there. */
function pathKey(path: string): string {
  const slashed = path.replaceAll('\\', '/')
  return /^[A-Za-z]:\//.test(slashed) || slashed.startsWith('//') ? slashed.toLowerCase() : slashed
}

/** The file a job writes: its source when it edits in place. */
function target(job: JobSettings): string | null {
  const path = job.output?.edit_in_place ? job.source.path : job.output?.path
  return path ? pathKey(path) : null
}

/** Object keys sorted: the server and the client may list a model's fields in another order. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .toSorted()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
  )
}

/**
 * The settings as the user chose them: a detected crop is left out, since the editor's resolve
 * does not detect it and *Add to queue* does.
 */
function chosen(job: JobSettings): string {
  const crop = job.dimensions?.crop
  const detected = crop !== undefined && (crop.mode ?? 'auto') !== 'manual' && crop.mode !== 'none'
  const kept = detected
    ? {
        ...job,
        dimensions: { ...job.dimensions, crop: { mode: crop.mode ?? 'auto' } },
      }
    : job
  return JSON.stringify(canonical(kept))
}

/** Whether two jobs have the same settings, a detected crop aside. */
export function sameSettings(a: JobSettings, b: JobSettings): boolean {
  return chosen(a) === chosen(b)
}

/** `job`'s place among the queue's `jobs`; `null` when the queue would take it. */
export function inQueue(job: JobSettings, jobs: readonly QueueJob[]): InQueue | null {
  const output = target(job)
  if (output === null) return null
  let found: InQueue | null = null
  for (const other of jobs) {
    if (!CLAIMING.has(other.state)) continue
    const writes = target(other.settings) === output
    if (writes && sameSettings(job, other.settings)) return 'same'
    if (writes || pathKey(other.settings.source.path) === output) found = 'other'
  }
  return found
}

/** Whether the queue can give the job new settings: it waits, or it ended without an output. */
export function replaceable(job: QueueJob): boolean {
  return job.state !== 'running' && job.state !== 'paused' && job.state !== 'done'
}

/** Whether a job of the queue, an ended one too, has these settings. */
export function isQueued(job: JobSettings, jobs: readonly QueueJob[]): boolean {
  return jobs.some(
    ({ settings }) => settings.source.path === job.source.path && sameSettings(job, settings),
  )
}

/** The source paths of the waiting, running and paused jobs. */
export function queuedSources(jobs: readonly QueueJob[]): Set<string> {
  return new Set(
    jobs.filter((job) => CLAIMING.has(job.state)).map((job) => pathKey(job.settings.source.path)),
  )
}

/** Whether `path` is the source of a job in `queued` (from `queuedSources`). */
export function sourceQueued(queued: ReadonlySet<string>, path: string): boolean {
  return queued.has(pathKey(path))
}
