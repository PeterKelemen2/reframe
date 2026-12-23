import { type ComputedRef, computed, nextTick, ref, shallowRef } from 'vue'

import { ApiError, apiQuiet, unwrap } from '@/api/client'
import { listText, text } from '@/api/text'
import type { BatchResolution, JobSettings, QueueJob, Resolution, SourceEntry } from '@/api/types'
import { languageName } from '@/components/base/languages'
import {
  type CellDifference,
  differencesFrom,
  entryTracks,
  rowDifference,
  rowLabels,
  sharedIssues,
  trackLabel,
} from '@/components/matrix/matrix'
import type { SourceStream } from '@/components/media/streams'
import { fileName } from '@/components/shell/format'
import { audioChips, subtitleChips } from '@/components/summary/tracks'
import { commitFocusedField } from '@/editor/focus'
import { DETECTION_CANCELLED, useEditorStore } from '@/stores/editor'
import { useQueueStore } from '@/stores/queue'
import { useSourcesStore } from '@/stores/sources'
import { useSystemStore } from '@/stores/system'
import { useTasksStore } from '@/stores/tasks'
import { useToastStore } from '@/stores/toasts'
import { useUiStore } from '@/stores/ui'

import { inQueue, isQueued } from './inQueue'
import { notQueued, type NotQueuedFile, type QueuedNoun, queuedToast } from './queuedToast'

/** A file of the group that cannot be queued as it is. */
export interface FailedFile {
  /** `null` when the file is no longer open. */
  sourceId: string | null
  label: string
  /** Its first error. */
  message: string
}

/** A file of the group whose output tracks differ from those of the file the editor shows. */
export interface DifferingFile {
  /** `null` when the file is no longer open. */
  sourceId: string | null
  path: string
  label: string
  /**
   * What its output gets or lacks, one sentence per difference:
   * `The output has Japanese audio only, without English DTS-HD MA 5.1 “English Dub”.`
   */
  lines: string[]
}

/** What *Add group to queue* asks when files have errors or differ from the shown file. */
export interface GroupQuestion {
  failed: FailedFile[]
  /** Files without errors whose tracks differ from the shown file's. */
  differing: DifferingFile[]
  /** The shown file's label (`E01`). */
  shown: string
  /** Every file of the group has an episode number. */
  episodes: boolean
  /** Files without errors that are not in the queue yet, which *Queue the valid files* queues. */
  valid: number
  /** The valid files whose tracks match the shown file's, which *Queue N like E01* queues. */
  matching: number
  /** Valid files with a stale override: they are queued without part of it. */
  stale: number
  /** Files without errors whose jobs are in the queue already: they are not queued again. */
  duplicates: number
  /** The warnings that every valid file has, or all but a few (as in the matrix), each once. */
  shared: SharedWarning[]
}

export interface SharedWarning {
  message: string
  /** The labels of the valid files without it (`E11`). */
  without: string[]
}

export interface QueueGroupOptions {
  /**
   * The user has seen the files that differ from the shown one (in the matrix): they are
   * queued without asking. Files with errors are still asked about.
   */
  reviewed?: boolean
  /**
   * Only the files whose tracks match the shown file's are queued: the ones that differ are left
   * out, as *Queue N like E01* does.
   */
  matching?: boolean
}

export type GroupAnswer = 'valid' | 'matching' | 'matrix' | 'cancel'

/** The crop detection that runs before a group is queued. */
export interface GroupDetection {
  /** What it does now: the file it measures, once it measures one. */
  message: string
}

export interface QueueGroup {
  /** A group is being resolved or queued. */
  busy: ComputedRef<boolean>
  /**
   * *Add group to queue*: resolves the group `groupId` with each file's crop detected, and queues
   * one job per file in episode order. The editor keeps what it shows: a group that is not the
   * edited one is resolved as its kept state has it. Files whose jobs are in the queue already
   * are left out, and when that leaves nothing, a toast says so without a question. When files
   * have errors or other tracks than the shown file, it asks first (queue the valid files, open
   * the matrix, or cancel); the matrix edits the group. Resolves to whether a job went in.
   */
  queueGroup(groupId: string, options?: QueueGroupOptions): Promise<boolean>
  /**
   * Queues one file of the edited group, resolved with its crop detected as `queueGroup` does;
   * a file with errors is a toast that says why.
   */
  queueFile(sourceId: string): Promise<void>
  /** The crop detection of the group being queued; `null` when none runs. */
  detection: ComputedRef<GroupDetection | null>
  /** Stops the crop detection: the group is not queued. */
  cancelDetection(): Promise<void>
  /** The question that waits for an answer. */
  question: ComputedRef<GroupQuestion | null>
  answer(choice: GroupAnswer): void
}

const NOT_ADDED_LIFE = 15_000
const PROBLEM_LIFE = 10_000
/** A second *Add group to queue* fails every job: the toast must still fit on the screen. */
const FAILED_LINES = 3

// Shared by every caller (the context menu, the status bar, the shortcut), so that a second click
// during a queueing does not queue the group twice.
const busy = ref(false)
const detectionTask = ref<string | null>(null)
let detectionCancelled = false
const question = shallowRef<GroupQuestion | null>(null)
let reply: ((choice: GroupAnswer) => void) | null = null

function ask(asked: GroupQuestion): Promise<GroupAnswer> {
  question.value = asked
  return new Promise((resolve) => (reply = resolve))
}

function answer(choice: GroupAnswer): void {
  const answered = reply
  question.value = null
  reply = null
  answered?.(choice)
}

function staleCount(rows: Resolution[]): number {
  return rows.filter((row) => row.issues?.some((issue) => issue.code === 'batch.override_stale'))
    .length
}

/** The language names a person reads in the dialog. */
function nameOfLanguage(tag: string | null | undefined): string {
  return languageName(useSystemStore().languages, tag, text('base.language.undetermined'))
}

/** A track the matrix took that the job does not write, as the matrix names it. */
function extraLine(stream: SourceStream): string {
  const key = stream.kind === 'audio' ? 'extraAudio' : 'extraSubtitle'
  return text(`matrix.queue.differs.${key}`, { track: trackLabel(stream, nameOfLanguage) })
}

/**
 * What the output of `row` gets that the shown file's does not, and what it has where the shown
 * file has more, from the file's resolved job.
 */
function outcomeLines(
  row: Resolution,
  difference: CellDifference,
  entry: SourceEntry | undefined,
  shown: string,
): string[] {
  const job = row.job
  if (job == null) return []
  const system = useSystemStore()
  const source = entry?.source ?? null
  const audio = audioChips(job, source, system.definitions)
  const subtitles = subtitleChips(job, source, undefined, system.definitions)
  const lines: string[] = []
  for (const stream of difference.extra) {
    const track = trackLabel(stream, nameOfLanguage)
    const chip = (stream.kind === 'audio' ? audio : subtitles).find(
      (found) => found.stream?.index === stream.index,
    )
    if (chip === undefined) {
      lines.push(extraLine(stream))
    } else if (stream.kind !== 'audio') {
      lines.push(text('matrix.queue.outcome.alsoSubtitle', { track }))
    } else if ('passthru' in chip && chip.passthru) {
      lines.push(text('matrix.queue.outcome.alsoAudioCopied', { track }))
    } else if ('encoder' in chip) {
      const format = [chip.encoder, chip.layout].filter(Boolean).join(' ')
      lines.push(text('matrix.queue.outcome.alsoAudio', { track, format }))
    }
  }
  for (const kind of ['audio', 'subtitle'] as const) {
    const absent = difference.absent.filter((stream) => stream.kind === kind)
    if (absent.length === 0) continue
    const written = kind === 'audio' ? audio : subtitles
    const missing = listText(absent.map((stream) => trackLabel(stream, nameOfLanguage)))
    const names = written.map((chip) => {
      const language = nameOfLanguage(chip.language)
      return chip.name && chip.name !== language ? `${language} “${chip.name}”` : language
    })
    const kept = listText([...new Set(names)])
    const key = kind === 'audio' ? 'Audio' : 'Subtitles'
    lines.push(
      written.length === 0
        ? text(`matrix.queue.outcome.no${key}`, { shown, absent: missing })
        : text(`matrix.queue.outcome.only${key}`, { kept, absent: missing }),
    )
  }
  return lines
}

/** Each row of `rows` without errors whose tracks differ from those of `shownPath`'s row. */
function differingFiles(
  resolution: BatchResolution,
  rows: readonly Resolution[],
  shownPath: string | null,
  shown: string,
  entries: readonly SourceEntry[],
): DifferingFile[] {
  const all = resolution.rows ?? []
  const labels = rowLabels(all, resolution.group?.members ?? [])
  const found = differencesFrom(all, resolution.columns ?? [], shownPath, entryTracks(entries))
  return rows.flatMap((row) => {
    const cells = found.get(row.path)
    if (cells === undefined || row.status === 'error') return []
    const entry = entries.find((candidate) => candidate.path === row.path)
    return [
      {
        sourceId: entry?.id ?? null,
        path: row.path,
        label: labels[all.indexOf(row)] ?? fileName(row.path),
        lines: outcomeLines(row, rowDifference(cells), entry, shown),
      },
    ]
  })
}

/** The matrix's shared warnings of `rows`, each message once; none for one row. */
function sharedWarnings(
  rows: readonly Resolution[],
  labelOf: (row: Resolution) => string,
): SharedWarning[] {
  const byPath = new Map(rows.map((row) => [row.path, row]))
  const found = new Map<string, SharedWarning>()
  for (const { issue, without } of sharedIssues(rows)) {
    if (issue.severity !== 'warning' || found.has(issue.message)) continue
    found.set(issue.message, {
      message: issue.message,
      without: without.map((path) => {
        const row = byPath.get(path)
        return row === undefined ? fileName(path) : labelOf(row)
      }),
    })
  }
  return [...found.values()]
}

/** Each row whose crop could not be detected, with the issue that says why. */
function uncropped(rows: Resolution[]): { row: Resolution; message: string }[] {
  return rows.flatMap((row) => {
    const issue = row.issues?.find((found) => found.code === 'batch.crop_not_detected')
    return issue ? [{ row, message: issue.message }] : []
  })
}

/** Uses stores only, so a click handler may call it outside a component's setup. */
export function useQueueGroup(): QueueGroup {
  const editor = useEditorStore()
  const queue = useQueueStore()
  const sources = useSourcesStore()
  const tasks = useTasksStore()
  const toasts = useToastStore()
  const ui = useUiStore()

  function edits(groupId: string): boolean {
    const target = editor.target
    return target?.kind === 'group' && target.groupId === groupId
  }

  /** The group's files that changed on disk since they were probed (listed without a source). */
  async function changedFiles(groupId: string): Promise<string[]> {
    const group = edits(groupId)
      ? editor.group
      : sources.grouping?.groups?.find((found) => found.id === groupId)
    const members = new Set((group?.members ?? []).map((member) => member.path))
    try {
      return unwrap(await apiQuiet.GET('/api/sources'))
        .filter((entry) => entry.source === null && members.has(entry.path))
        .map((entry) => fileName(entry.path))
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      return []
    }
  }

  async function showProblem(error: ApiError, groupId: string): Promise<void> {
    // The failed edit has shown its own toast.
    if (error.problem.code === 'edit.failed') return
    const changed = error.problem.code === 'source.stale' ? await changedFiles(groupId) : []
    const n = changed.length
    toasts.push(
      n > 0
        ? {
            severity: 'error',
            summary: text('matrix.queue.changed', { n }),
            detail: [text('matrix.queue.changedHelp', { n }), ...changed].join('\n'),
            life: PROBLEM_LIFE,
          }
        : {
            severity: 'error',
            summary: error.problem.title,
            detail: error.problem.detail ?? undefined,
            life: PROBLEM_LIFE,
          },
    )
  }

  /**
   * Episodes when every file of the group queued has an episode number, else files. The group
   * need not be the edited one.
   */
  function nounOf(groupId: string | null): QueuedNoun {
    const queued = sources.grouping?.groups?.find((found) => found.id === groupId)
    const members = queued?.members ?? editor.group?.members ?? []
    return members.length > 0 && members.every((member) => member.episode != null)
      ? 'episodes'
      : 'files'
  }

  /** The rows whose jobs are in the queue already, each with the reason it is not queued. */
  function alreadyQueued(rows: readonly Resolution[]): Map<Resolution, NotQueuedFile> {
    const found = new Map<Resolution, NotQueuedFile>()
    for (const row of rows) {
      if (row.status === 'error' || row.job == null) continue
      const place = inQueue(row.job, queue.jobs)
      if (place === null) continue
      const reason = text(place === 'same' ? 'shell.queued.claimed' : 'shell.queued.claimedOther')
      found.set(row, { name: fileName(row.path), reason })
    }
    return found
  }

  /**
   * The files of the edited group's matrix when every one of them is in the queue already with
   * its settings, else `null`. The matrix must be current: a newer edit may change the jobs.
   */
  function queuedBefore(groupId: string): NotQueuedFile[] | null {
    const rows = editor.resolution?.rows ?? []
    if (!edits(groupId) || editor.resolving || editor.editing || rows.length === 0) return null
    const found = alreadyQueued(rows)
    return found.size === rows.length ? [...found.values()] : null
  }

  /**
   * One toast of what the queue did with the jobs of `rows`, and of `skipped`, the files that
   * were not sent. Resolves to whether a job went in.
   */
  function reportAdded(
    rows: Resolution[],
    added: QueueJob[],
    groupId: string | null,
    skipped: readonly NotQueuedFile[] = [],
  ): boolean {
    const noun = nounOf(groupId)
    const failed = added.filter((job) => job.state === 'failed')
    const stale = staleCount(rows)
    const notCropped = uncropped(rows)
    const queued = queuedToast(added, noun)
    let summary = queued.summary
    let failedText: string[] = []
    if (failed.length > 0 || skipped.length > 0) {
      ;({ summary, lines: failedText } = notQueued(added, noun, FAILED_LINES, skipped))
    } else if (notCropped.length > 0) {
      summary = text('matrix.queue.queuedUncropped', {
        n: added.length,
        uncropped: notCropped.length,
      })
    }
    const lines = [
      ...(stale > 0 ? [text('matrix.queue.stale', { n: stale })] : []),
      ...failedText,
      ...notCropped
        .slice(0, FAILED_LINES)
        .map(({ row, message }) =>
          text('matrix.queue.failedLine', { name: fileName(row.path), reason: message }),
        ),
      ...(notCropped.length > FAILED_LINES
        ? [text('matrix.queue.moreUncropped', { n: notCropped.length - FAILED_LINES })]
        : []),
    ]
    const accepted = failed.length < added.length
    if (failed.length === 0 && skipped.length === 0 && lines.length === 0) {
      toasts.push(queued)
      return accepted
    }
    toasts.push({
      severity: 'warn',
      summary,
      detail: lines.length > 0 ? lines.join('\n') : undefined,
      actions: accepted ? ['start', 'openQueue', 'undo'] : ['openQueue'],
      jobs: added.map((job) => job.id),
      life: NOT_ADDED_LIFE,
    })
    return accepted
  }

  async function queueGroup(groupId: string, options: QueueGroupOptions = {}): Promise<boolean> {
    if (busy.value) return false
    busy.value = true
    // The dialog gives the focus back to what had it when it opened, which may be the page.
    const opener = document.activeElement
    let choice: GroupAnswer | null = null
    detectionCancelled = false
    try {
      commitFocusedField()
      // A group queued already needs no crop detection to say so.
      const before = queuedBefore(groupId)
      if (before !== null) return reportAdded([], [], groupId, before)
      let resolution: BatchResolution
      const edited = edits(groupId)
      try {
        // Queueing detects each file's crop: the matrix shown while editing does not.
        const detect = {
          detectCrop: true,
          onTask: (taskId: string) => (detectionTask.value = taskId),
        }
        resolution = edited
          ? await editor.resolveNow(detect)
          : await editor.resolveGroup(groupId, detect)
      } catch (error) {
        // Neither shows a toast of its own.
        if (!(error instanceof ApiError)) throw error
        if (error.problem.code !== DETECTION_CANCELLED) await showProblem(error, groupId)
        return false
      } finally {
        detectionTask.value = null
      }
      // A Cancel that came as the task ended (the server had nothing left to cancel).
      if (detectionCancelled) return false
      const all = resolution.rows ?? []
      const duplicates = alreadyQueued(all)
      const skipped = [...duplicates.values()]
      const failed = all.filter((row) => row.status === 'error')
      let rows = all.filter((row) => !duplicates.has(row))
      if (failed.length === 0 && rows.length === 0) return reportAdded([], [], groupId, skipped)
      const labels = rowLabels(all, resolution.group?.members ?? [])
      const labelOf = (row: Resolution) => labels[all.indexOf(row)] ?? fileName(row.path)
      const shownId = editor.target?.kind === 'group' ? editor.target.sourceId : null
      const shownPath =
        sources.entries.find((entry) => entry.id === shownId)?.path ??
        resolution.group?.representative ??
        null
      const shownRow = all.find((row) => row.path === shownPath)
      const shown = shownRow === undefined ? '' : labelOf(shownRow)
      const differs = differingFiles(resolution, rows, shownPath, shown, sources.entries)
      // The user who has looked at the matrix, or who leaves them out, is not asked about them.
      const differing = options.reviewed || options.matching ? [] : differs
      if (failed.length > 0 || differing.length > 0) {
        const files = failed.map((row) => ({
          sourceId: sources.entries.find((entry) => entry.path === row.path)?.id ?? null,
          label: labelOf(row),
          message: row.issues?.find((issue) => issue.severity === 'error')?.message ?? '',
        }))
        const episodes = (resolution.group?.members ?? []).every((member) => member.episode != null)
        rows = rows.filter((row) => row.status !== 'error')
        choice = await ask({
          failed: files,
          differing,
          shown,
          episodes,
          valid: rows.length,
          matching: rows.length - differing.length,
          stale: staleCount(rows),
          duplicates: skipped.length,
          shared: sharedWarnings(rows, labelOf),
        })
        if (choice === 'cancel') return false
        if (choice === 'matrix') {
          if (edited || (await editor.editGroup(groupId))) {
            ui.openMatrix(files[0]?.sourceId ?? differing[0]?.sourceId ?? null)
          }
          return false
        }
      }
      if (choice === 'matching' || options.matching) {
        const left = new Set(differs.map((file) => file.path))
        rows = rows.filter((row) => !left.has(row.path))
      }
      const jobs = rows.flatMap((row): JobSettings[] => (row.job ? [row.job] : []))
      if (jobs.length === 0) return false
      const added = await queue.add(jobs)
      if (all.every((row) => row.job != null && isQueued(row.job, queue.jobs))) {
        editor.groupQueued(resolution)
      }
      return reportAdded(rows, added, groupId, skipped)
    } catch (error) {
      // The API client has shown the problem as a toast.
      if (!(error instanceof ApiError)) throw error
      return false
    } finally {
      busy.value = false
      if (choice !== null && choice !== 'matrix' && opener instanceof HTMLElement) {
        await nextTick()
        opener.focus()
      }
    }
  }

  async function queueFile(sourceId: string): Promise<void> {
    const target = editor.target
    if (busy.value || target?.kind !== 'group') return
    busy.value = true
    detectionCancelled = false
    try {
      commitFocusedField()
      let resolution: BatchResolution
      try {
        resolution = await editor.resolveNow({
          detectCrop: true,
          only: sourceId,
          onTask: (taskId) => (detectionTask.value = taskId),
        })
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        if (error.problem.code !== DETECTION_CANCELLED) await showProblem(error, target.groupId)
        return
      } finally {
        detectionTask.value = null
      }
      if (detectionCancelled) return
      const [row] = resolution.rows ?? []
      if (row === undefined) return
      if (row.status === 'error' || !row.job) {
        toasts.push({
          severity: 'warn',
          summary: text('editor.add.hasErrors'),
          detail: row.issues?.find((issue) => issue.severity === 'error')?.message,
          life: NOT_ADDED_LIFE,
        })
        return
      }
      const queuedAlready = alreadyQueued([row])
      if (queuedAlready.size > 0) {
        reportAdded([], [], target.groupId, [...queuedAlready.values()])
        return
      }
      reportAdded([row], await queue.add([row.job]), target.groupId)
    } catch (error) {
      // The API client has shown the problem as a toast.
      if (!(error instanceof ApiError)) throw error
    } finally {
      busy.value = false
    }
  }

  const detection = computed<GroupDetection | null>(() => {
    const taskId = detectionTask.value
    if (taskId === null) return null
    const task = tasks.tasks[taskId]
    // Before its first file the task's message names no file.
    const measuring = task?.progress != null ? task.message : null
    return { message: measuring || text('group.banner.detecting') }
  })

  async function cancelDetection(): Promise<void> {
    const taskId = detectionTask.value
    if (taskId === null) return
    detectionCancelled = true
    try {
      await tasks.cancel(taskId)
    } catch (error) {
      // The API client has shown the problem as a toast.
      if (!(error instanceof ApiError)) throw error
    }
  }

  return {
    busy: computed(() => busy.value),
    queueGroup,
    queueFile,
    detection,
    cancelDetection,
    question: computed(() => question.value),
    answer,
  }
}
