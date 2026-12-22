import type { JobProgress, JobState, QueueJob, ValidationIssue } from '@/api/types'
import type { StatusTone } from '@/components/base/types'
import { fileName, type FormatNumber, formatDuration } from '@/components/shell/format'
import { formatBytes, type Translate } from '@/components/summary/format'

export const STATE_TONE: Record<JobState, StatusTone> = {
  waiting: 'off',
  running: 'busy',
  paused: 'warn',
  done: 'ok',
  failed: 'error',
  cancelled: 'off',
  interrupted: 'warn',
}

/** The error of a failed job whose encoder was not available, with its fixes. */
export function encoderUnavailable(job: QueueJob): ValidationIssue | null {
  if (job.state !== 'failed') return null
  return (
    (job.issues ?? []).find(
      (issue) => issue.code === 'encoder.unavailable' && issue.severity === 'error',
    ) ?? null
  )
}

/** The state as the queue shows it: a failed job says when its encoder was unavailable. */
export function jobStateLabel(job: QueueJob, t: Translate): string {
  if (encoderUnavailable(job) !== null) return t('queue.state.failedEncoder')
  return stateLabel(job.state, t)
}

export function stateLabel(state: JobState, t: Translate): string {
  switch (state) {
    case 'waiting':
      return t('queue.state.waiting')
    case 'running':
      return t('queue.state.running')
    case 'paused':
      return t('queue.state.paused')
    case 'done':
      return t('queue.state.done')
    case 'failed':
      return t('queue.state.failed')
    case 'cancelled':
      return t('queue.state.cancelled')
    case 'interrupted':
      return t('queue.state.interrupted')
  }
}

/** The running step: `Pass 1 of 2`, `Encoding · step 2 of 3`; `null` for a one-step encode. */
export function stepText(progress: JobProgress, t: Translate): string | null {
  const kind = (() => {
    switch (progress.step_kind) {
      case 'analyse':
        return t('queue.step.analyse')
      case 'pass1':
        return t('queue.step.pass1')
      case 'pass2':
        return t('queue.step.pass2')
      case 'encode':
        return t('queue.step.encode')
      case 'header_edit':
        return t('queue.step.headerEdit')
      case 'finalize':
        return t('queue.step.finalize')
      case null:
      case undefined:
        return null
    }
  })()
  if (progress.step_count <= 1) {
    return progress.step_kind === 'encode' ? null : kind
  }
  const step = t('queue.step.of', { n: progress.step + 1, count: progress.step_count })
  return kind === null ? step : t('queue.step.withKind', { kind, step })
}

/** The live columns of a running or paused job; `null` where the job has no value. */
export interface LiveColumns {
  percent: number | null
  percentText: string | null
  step: string | null
  fps: string | null
  speed: string | null
  eta: string | null
  size: string | null
  /** The size of a done job's output as a share of its source's: `(46.25% of original)`. */
  share: string | null
}

const NONE: LiveColumns = {
  percent: null,
  percentText: null,
  step: null,
  fps: null,
  speed: null,
  eta: null,
  size: null,
  share: null,
}

function known(value: number | null | undefined): value is number {
  return value !== null && value !== undefined && Number.isFinite(value)
}

function digits(count: number): Intl.NumberFormatOptions {
  return { minimumFractionDigits: count, maximumFractionDigits: count }
}

/**
 * A done job's output size in percent of its source's; `null` where the two do not compare: a
 * part of the source, or an edit of the source itself.
 */
function shareOfSource(job: QueueJob): number | null {
  const { source, range, output } = job.settings
  if ((range?.kind ?? 'full') !== 'full' || output?.edit_in_place) return null
  const before = source.fingerprint?.size
  return before && job.output_size ? (100 * job.output_size) / before : null
}

export function liveColumns(job: QueueJob, t: Translate, n: FormatNumber): LiveColumns {
  const percentText = (value: number) => t('queue.units.percent', { value: n(value, digits(1)) })
  const bytes = (value: number | null | undefined) =>
    known(value) ? formatBytes(value, t, n) : null
  if (job.state === 'done') {
    const share = shareOfSource(job)
    return {
      ...NONE,
      percent: 100,
      percentText: percentText(100),
      size: bytes(job.output_size),
      share: share === null ? null : t('queue.units.ofOriginal', { value: n(share, digits(2)) }),
    }
  }
  const progress = job.progress
  if ((job.state !== 'running' && job.state !== 'paused') || !progress) return NONE
  const percent = Math.max(0, Math.min(100, progress.percent))
  return {
    percent,
    percentText: percentText(percent),
    step: stepText(progress, t),
    fps: known(progress.fps) ? t('queue.units.fps', { value: n(progress.fps, digits(1)) }) : null,
    speed: known(progress.speed)
      ? t('queue.units.speed', { value: n(progress.speed, digits(2)) })
      : null,
    eta: job.state === 'running' ? formatDuration(progress.eta) : null,
    size: bytes(progress.output_size),
    share: null,
  }
}

export function sourceName(job: QueueJob): string {
  return fileName(job.settings.source.path)
}

/** The output's file name: the final one once the run chose it, else the planned one. */
export function outputPath(job: QueueJob): string | null {
  return job.output_path || job.settings.output?.path || null
}

export type JobAction =
  | 'start'
  | 'pause'
  | 'resume'
  | 'cancel'
  | 'retry'
  | 'duplicate'
  | 'edit'
  | 'remove'
  | 'log'
  | 'reveal'

/**
 * The actions that fit the job's state, in the row's order. `held`: the job is waiting and the
 * runner does not take it now, so a Start of this job alone would run it.
 */
export function jobActions(job: QueueJob, canReveal: boolean, held = false): JobAction[] {
  const actions: JobAction[] = []
  switch (job.state) {
    case 'running':
      actions.push('pause', 'cancel')
      break
    case 'paused':
      actions.push('resume', 'cancel')
      break
    case 'waiting':
      if (held) actions.push('start')
      actions.push('cancel')
      break
    case 'failed':
    case 'cancelled':
    case 'interrupted':
      actions.push('retry')
      break
    case 'done':
      break
  }
  actions.push('log', 'edit', 'duplicate')
  if (job.state !== 'running' && job.state !== 'paused') actions.push('remove')
  if (canReveal && job.state === 'done' && outputPath(job) !== null) actions.push('reveal')
  return actions
}

/**
 * Whether the job's place in the queue matters: a done job never runs again, but Retry runs a
 * failed, cancelled or interrupted one at the place it kept.
 */
export function canMove(job: QueueJob): boolean {
  return job.state !== 'done'
}

/**
 * The nearest job above (`step` -1) or below (1) that `jobs[index]` can swap places with, past
 * the done ones; `null` for none.
 */
export function moveTarget(jobs: readonly QueueJob[], index: number, step: -1 | 1): number | null {
  for (let at = index + step; at >= 0 && at < jobs.length; at += step) {
    const other = jobs[at]
    if (other !== undefined && canMove(other)) return at
  }
  return null
}

/**
 * What the runner takes: every waiting job, only some (another front end's start with job
 * ids), or none (stopped). `onlyCount` counts the named jobs still in the queue: `only` keeps
 * the ids of jobs that have left it until the run goes idle.
 */
export interface RunState {
  mode: 'all' | 'only' | 'stopped'
  onlyCount: number
  /** Waiting jobs the runner does not take now: a Start would run them. */
  held: number
}

/** Whether the runner leaves this waiting job alone: stopped, or taking only other jobs. */
export function isHeld(
  job: QueueJob,
  processing: boolean,
  only: readonly string[] | null,
): boolean {
  if (job.state !== 'waiting') return false
  return !processing || (only !== null && !only.includes(job.id))
}

export function runState(
  processing: boolean,
  only: readonly string[] | null,
  jobs: readonly QueueJob[],
): RunState {
  const waiting = jobs.filter((job) => job.state === 'waiting')
  if (!processing) return { mode: 'stopped', onlyCount: 0, held: waiting.length }
  if (only === null) return { mode: 'all', onlyCount: 0, held: 0 }
  const named = new Set(only)
  return {
    mode: 'only',
    onlyCount: jobs.filter((job) => named.has(job.id)).length,
    held: waiting.filter((job) => !named.has(job.id)).length,
  }
}

const STAMP = /^(\[\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\] ?)(.*)$/s

/** A log line as its time stamp (Reframe's own lines have one) and the rest; `''` for none. */
export function splitStamp(line: string): [stamp: string, text: string] {
  const found = STAMP.exec(line)
  return found ? [found[1] ?? '', found[2] ?? ''] : ['', line]
}
