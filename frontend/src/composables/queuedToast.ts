import { text } from '@/api/text'
import type { QueueJob } from '@/api/types'
import { fileName } from '@/components/shell/format'
import type { Toast } from '@/stores/toasts'

/** What the jobs of an add are, for the toast's count. */
export type QueuedNoun = 'episodes' | 'files'

/** Long enough to reach its actions; the pointer on it holds it. */
export const QUEUED_LIFE = 8_000

/** The issue of a job whose output a job already in the queue writes. */
const OUTPUT_CLAIMED = 'queue.output_claimed'

/** The folder of a path, as the server spells it. */
function folderOf(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut > 0 ? path.slice(0, cut) : path
}

/** The value every job has, else `null`. */
function shared<T>(jobs: readonly QueueJob[], value: (job: QueueJob) => T | null | undefined) {
  const values = new Set(jobs.map((job) => value(job) ?? null))
  const [only] = values
  return values.size === 1 ? (only ?? null) : null
}

/**
 * The toast of jobs that went into the queue waiting: one by its output name, more by their
 * count; their preset and output folder when they share them; Start now and Open queue.
 */
export function queuedToast(jobs: readonly QueueJob[], noun: QueuedNoun): Omit<Toast, 'id'> {
  const [first] = jobs
  const summary =
    jobs.length === 1 && first !== undefined
      ? text('shell.queued.one', { name: fileName(first.settings.output?.path ?? '') })
      : text(`shell.queued.${noun}`, { n: jobs.length })
  const preset = shared(jobs, (job) => job.settings.preset_name)
  const folder = shared(jobs, (job) => {
    const path = job.settings.output?.path
    return path ? folderOf(path) : null
  })
  return {
    severity: 'success',
    summary,
    detail: preset ?? undefined,
    path: folder ?? undefined,
    actions: ['start', 'openQueue'],
    life: QUEUED_LIFE,
  }
}

/** Why a job of an add failed, short and the same for every job with that reason. */
function reasonOf(job: QueueJob): string {
  if (job.issues?.some((issue) => issue.code === OUTPUT_CLAIMED)) {
    return text('shell.queued.claimed')
  }
  return job.error ?? text('shell.queued.noReason')
}

/**
 * One line per reason of the failed jobs, at most `limit` reasons, then how many more jobs
 * failed: a reason that many jobs share is one line.
 */
function failedLines(failed: readonly QueueJob[], noun: QueuedNoun, limit: number): string[] {
  const byReason = new Map<string, QueueJob[]>()
  for (const job of failed) {
    const reason = reasonOf(job)
    byReason.set(reason, [...(byReason.get(reason) ?? []), job])
  }
  const groups = [...byReason]
  const lines = groups.slice(0, limit).map(([reason, jobs]) =>
    jobs.length === 1 && jobs[0] !== undefined
      ? text('shell.queued.failedLine', {
          name: fileName(jobs[0].settings.source.path),
          reason,
        })
      : text(`shell.queued.notQueued.${noun}`, { n: jobs.length, reason }),
  )
  const more = groups.slice(limit).reduce((sum, [, jobs]) => sum + jobs.length, 0)
  return more > 0 ? [...lines, text('shell.queued.moreFailed', { n: more })] : lines
}

/**
 * The summary and the lines of an add whose jobs did not all go in waiting. Jobs that all
 * failed for one reason are one summary: "12 episodes not queued: already in the queue".
 */
export function notQueued(
  added: readonly QueueJob[],
  noun: QueuedNoun,
  limit: number,
): { summary: string; lines: string[] } {
  const failed = added.filter((job) => job.state === 'failed')
  const lines = failedLines(failed, noun, limit)
  const [only] = lines
  if (failed.length === added.length && failed.length > 1 && lines.length === 1 && only) {
    return { summary: only, lines: [] }
  }
  const waiting = added.length - failed.length
  const summary =
    waiting === 0
      ? text(`shell.queued.none.${noun}`, { n: added.length })
      : text(`shell.queued.some.${noun}`, { n: added.length, queued: waiting })
  return { summary, lines }
}
