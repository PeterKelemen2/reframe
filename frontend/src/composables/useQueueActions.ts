import { type ComputedRef, computed, ref, shallowRef, watch, type WatchStopHandle } from 'vue'
import { useI18n } from 'vue-i18n'

import { ApiError, apiQuiet, unwrap } from '@/api/client'
import type { JobSettings, QueueJob, SourceEntry, ValidationIssue } from '@/api/types'
import { fileName } from '@/components/shell/format'
import { panelItems } from '@/components/sources/panel'
import { commitFocusedField } from '@/editor/focus'
import { useEditorStore } from '@/stores/editor'
import { useQueueStore } from '@/stores/queue'
import { useSourcesStore } from '@/stores/sources'
import { useToastStore } from '@/stores/toasts'
import { useValidationStore } from '@/stores/validation'

import { inQueue, queuedSources, replaceable, sourceQueued } from './inQueue'
import { notQueued, queuedToast, updatedToast } from './queuedToast'
import { useQueueGroup } from './useQueueGroup'
import { useQueueStart } from './useQueueStart'

/** The batch group of the file the editor shows: the edited group, or the open file's group. */
export interface ActiveGroup {
  groupId: string
  /** Its open files. */
  count: number
  /** Every one of them has an episode number. */
  episodes: boolean
  /** The shown file's episode label (`E01`); `null` when its file name stands for it. */
  label: string | null
}

/** The open file has changes that its group's settings do not have. */
export interface ChangesQuestion {
  groupId: string
  /** The open file's episode label, else its file name. */
  label: string
}

export interface QueueActions {
  /**
   * The primary add can run: the active group's (nothing is being queued), else the editor's
   * job's (it had no error at its last check). A check or an edit on its way does not count:
   * the add waits for them.
   */
  canAdd: ComputedRef<boolean>
  /** *Only E01* can run (in a group). */
  canAddOnly: ComputedRef<boolean>
  /** At least one source is open and no add is under way. */
  canAddAll: ComputedRef<boolean>
  /** Waiting jobs that a Start would hand to the runner. */
  canStart: ComputedRef<boolean>
  /** An add is under way (it may still wait for the job's check). */
  busy: ComputedRef<boolean>
  /** The group the primary add queues; `null`: it adds the editor's job. */
  activeGroup: ComputedRef<ActiveGroup | null>
  /** The primary add gives the queue's job that is open for a change its new settings. */
  updating: ComputedRef<boolean>
  /** The primary add's label: *Add 12 episodes to queue*, *Add to queue*. */
  addLabel: ComputedRef<string>
  /**
   * How many jobs of what the primary add queues are in the queue already, with the settings
   * the editor has; `null` while any of them is not (then the add would queue it).
   */
  queued: ComputedRef<number | null>
  /** The label of the queued state: *12 queued · Open queue*. */
  queuedLabel: ComputedRef<string>
  /** The question the primary add asked before it queues the group. */
  changes: ComputedRef<ChangesQuestion | null>
  /**
   * The primary add (`Ctrl+Enter`): in a group, every open file of the group, with the group's
   * settings; a file of the group open alone with changes of its own asks first (`changes`).
   * Else the editor's job as the screen shows it: first the focused field's value and the edits
   * on their way go into the job and the job is checked. A job that cannot be added then is a
   * toast that says why.
   */
  addCurrent(): Promise<void>
  /** Queues the active group without asking; answers `changes`. */
  addGroup(): Promise<void>
  /** Drops the question in `changes`. */
  dismissChanges(): void
  /** The shown file alone, as a job of its own: in a group, and while `updating`. */
  addOnly(): Promise<void>
  /** Drafts every open source with the editor's preset and adds those without errors. */
  addAll(): Promise<void>
  /** Starts the queue. */
  start(): Promise<void>
}

type Outcome = { entry: SourceEntry; job: JobSettings } | { entry: SourceEntry; reason: string }

/** Why the open job cannot be added now. */
type Blocker =
  | { kind: 'checking' }
  | { kind: 'unchecked' }
  | { kind: 'edit'; reason: string }
  | { kind: 'error'; message: string }
  | { kind: 'noPath' }

const NOT_ADDED_LIFE = 15_000
/** An add that waits longer for the job's check gives up (a server that does not answer). */
const SETTLE_LIMIT = 20_000

// Shared by every caller (the status bar's buttons and the shortcut), so that a second click or
// a held Ctrl+Enter during an add does not queue the job twice.
const busy = ref(false)
const changes = shallowRef<ChangesQuestion | null>(null)

/** The request body is read later than the click; a copy keeps edits made meanwhile out of it. */
function snapshot(job: JobSettings): JobSettings {
  return JSON.parse(JSON.stringify(job)) as JobSettings
}

function firstError(issues: readonly ValidationIssue[] | undefined): ValidationIssue | undefined {
  return issues?.find((issue) => issue.severity === 'error')
}

/** The API client has already shown the problem as a toast. */
function shown(error: unknown): void {
  if (!(error instanceof ApiError)) throw error
}

/** The status bar's queue actions; the shortcut uses `addCurrent` too. */
export function useQueueActions(): QueueActions {
  const { t } = useI18n()
  const editor = useEditorStore()
  const validation = useValidationStore()
  const queue = useQueueStore()
  const sources = useSourcesStore()
  const toasts = useToastStore()
  const group = useQueueGroup()

  /** The queue's job that the open job replaces; `null` once it runs, is done or is gone. */
  const updated = computed<QueueJob | null>(() => {
    const id = editor.queuedJobId
    const job = id === null ? undefined : queue.byId(id)
    return job !== undefined && editor.target?.kind === 'job' && replaceable(job) ? job : null
  })
  const updating = computed(() => updated.value !== null)

  const activeGroup = computed<ActiveGroup | null>(() => {
    const target = editor.target
    if (target === null) return null
    for (const item of panelItems(sources.entries, sources.grouping)) {
      if (item.kind !== 'group') continue
      const open = item.rows.find((row) => row.entry.id === target.sourceId)
      if (target.kind === 'group' ? item.group.id !== target.groupId : open === undefined) {
        continue
      }
      return {
        groupId: item.group.id,
        count: item.rows.length,
        episodes: item.rows.every((row) => row.member.episode != null),
        label: open?.member.episode == null ? null : open.label,
      }
    }
    return null
  })

  const addLabel = computed(() => {
    if (updating.value) return t('shell.queue.update')
    const active = activeGroup.value
    if (active === null) return t('shell.queue.add')
    const key = active.episodes ? 'shell.queue.addEpisodes' : 'shell.queue.addFiles'
    return t(key, { n: active.count }, active.count)
  })

  // From the queue's jobs, not from a flag of the last add: it holds after a reload, and a job
  // removed from the queue gives the add back.
  const queued = computed<number | null>(() => {
    const target = editor.target
    const active = activeGroup.value
    if (target?.kind === 'group') {
      if (editor.resolving || editor.editing) return null
      const open = new Set(
        panelItems(sources.entries, sources.grouping)
          .flatMap((item) =>
            item.kind === 'group' && item.group.id === target.groupId ? item.rows : [],
          )
          .map((row) => row.entry.path),
      )
      const rows = (editor.resolution?.rows ?? []).filter((row) => open.has(row.path))
      if (rows.length === 0 || rows.length < open.size) return null
      const all = rows.every((row) => row.job != null && inQueue(row.job, queue.jobs) === 'same')
      return all ? rows.length : null
    }
    if (active !== null && !updating.value) {
      // A member open alone queues the group's kept settings, which the editor does not show.
      const paths = queuedSources(queue.jobs)
      const members = panelItems(sources.entries, sources.grouping).flatMap((item) =>
        item.kind === 'group' && item.group.id === active.groupId ? item.rows : [],
      )
      const all = members.every((row) => sourceQueued(paths, row.entry.path))
      return members.length > 0 && all ? members.length : null
    }
    const job = editor.job
    if (job === null || editor.loading || editor.editing) return null
    return inQueue(job, queue.jobs) === 'same' ? 1 : null
  })

  const queuedLabel = computed(() => {
    const count = queued.value ?? 0
    return t('shell.queue.queuedState', { n: count }, count)
  })

  const groupFree = computed(() => !busy.value && !group.busy.value)
  // A check or an edit on its way does not turn it off: a click on the button blurs the field
  // that was typed in, its value goes into the job, and the button must stay enabled under the
  // pointer. The add waits for them.
  const canAddJob = computed(
    () =>
      editor.job !== null &&
      !editor.loading &&
      !validation.hasErrors &&
      Boolean(editor.job.output?.path) &&
      groupFree.value,
  )
  const canAdd = computed(() =>
    (activeGroup.value !== null && !updating.value) || editor.target?.kind === 'group'
      ? groupFree.value
      : canAddJob.value,
  )
  const canAddOnly = computed(() =>
    editor.target?.kind === 'group' ? groupFree.value : canAddJob.value,
  )
  const canAddAll = computed(() => sources.entries.length > 0 && !busy.value)
  const { canStart, start } = useQueueStart()

  /**
   * Resolves once what the screen shows is in the job and the job has been checked, or after
   * `SETTLE_LIMIT`: `false` when another job was opened meanwhile. A failed check is asked once
   * more.
   */
  function settled(): Promise<boolean> {
    commitFocusedField()
    editor.flushEdits()
    const session = editor.session
    let retried = false
    return new Promise((resolve) => {
      let stop: WatchStopHandle | undefined
      let over = false
      const limit = setTimeout(() => finish(true), SETTLE_LIMIT)
      function finish(value: boolean): void {
        if (over) return
        over = true
        clearTimeout(limit)
        stop?.()
        resolve(value)
      }
      // Not `sync`: an edit that lands makes the check pending in the same change, and that
      // must be seen together.
      stop = watch(
        () =>
          [
            editor.session,
            editor.loading,
            editor.editing,
            validation.pending,
            validation.failed,
          ] as const,
        () => {
          if (over) return
          if (editor.session !== session) return finish(false)
          if (editor.loading || editor.editing) return
          if (validation.pending) {
            validation.flush()
            return
          }
          if (validation.failed && !retried) {
            retried = true
            validation.flush()
            return
          }
          finish(true)
        },
        { immediate: true },
      )
      if (over) stop()
    })
  }

  /** Why the open job cannot be added as it is now; `null`: it can. */
  function blocker(job: JobSettings): Blocker | null {
    if (editor.loading || editor.editing || validation.pending) return { kind: 'checking' }
    if (editor.editFailure !== null) return { kind: 'edit', reason: editor.editFailure }
    if (validation.failed) return { kind: 'unchecked' }
    const error = firstError(validation.issues)
    if (error) return { kind: 'error', message: error.message }
    if (!job.output?.path) return { kind: 'noPath' }
    return null
  }

  /** A line of *Add all*'s list: "name: reason". */
  function lineReason(found: Blocker): string {
    switch (found.kind) {
      case 'checking':
        return t('shell.queue.stillChecking')
      case 'unchecked':
        return t('editor.add.uncheckedLine')
      case 'edit':
        return t('editor.add.editLine', { reason: found.reason })
      case 'error':
        return found.message
      case 'noPath':
        return t('shell.queue.noOutputPath')
    }
  }

  function toastReason(found: Blocker): string {
    switch (found.kind) {
      case 'checking':
        return t('editor.add.checking')
      case 'unchecked':
        return t('editor.add.unchecked')
      case 'edit':
        return t('editor.add.edit', { reason: found.reason })
      case 'error':
        return found.message
      case 'noPath':
        return t('editor.add.noPath')
    }
  }

  /** The open file of a group has edits that no *Apply to group* took. */
  function ownChanges(): boolean {
    if (editor.target?.kind !== 'job') return false
    commitFocusedField()
    return (editor.jobChanged || editor.editing) && editor.lastMerged !== editor.job
  }

  function groupToQueue(): string | null {
    const target = editor.target
    return target?.kind === 'group' ? target.groupId : (activeGroup.value?.groupId ?? null)
  }

  async function addGroup(): Promise<void> {
    changes.value = null
    const groupId = groupToQueue()
    if (groupId === null || !groupFree.value) return
    await group.queueGroup(groupId)
  }

  async function addCurrent(): Promise<void> {
    if (updating.value) {
      await addJob(true)
      return
    }
    const groupId = groupToQueue()
    if (groupId === null) {
      await addJob()
      return
    }
    if (!groupFree.value) return
    const target = editor.target
    if (target?.kind === 'job' && ownChanges()) {
      const entry = sources.entries.find((found) => found.id === target.sourceId)
      changes.value = {
        groupId,
        label: activeGroup.value?.label ?? fileName(entry?.path ?? ''),
      }
      return
    }
    await addGroup()
  }

  async function addOnly(): Promise<void> {
    const target = editor.target
    if (target?.kind === 'group') {
      if (groupFree.value) await group.queueFile(target.sourceId)
      return
    }
    await addJob()
  }

  async function addJob(update = false): Promise<void> {
    if (busy.value || editor.job === null || editor.loading) return
    busy.value = true
    try {
      if (!(await settled())) return
      const job = editor.job
      if (job === null) return
      const found = blocker(job)
      if (found !== null) {
        toasts.push({
          severity: 'warn',
          summary: t(found.kind === 'error' ? 'editor.add.hasErrors' : 'editor.add.notAdded'),
          detail: toastReason(found),
          life: NOT_ADDED_LIFE,
        })
        return
      }
      // Read after the wait: the job can have started meanwhile.
      const old = update ? updated.value : null
      if (update && old === null) {
        toasts.push({
          severity: 'warn',
          summary: t('shell.queue.updateGone'),
          detail: t('shell.queue.updateGoneDetail'),
          actions: ['openQueue'],
          life: NOT_ADDED_LIFE,
        })
        return
      }
      const others = queue.jobs.filter((other) => other.id !== old?.id)
      const place = inQueue(job, others)
      if (place !== null) {
        const reason = t(place === 'same' ? 'shell.queued.claimed' : 'shell.queued.claimedOther')
        const { summary, lines } = notQueued([], 'files', 1, [
          { name: fileName(job.source.path), reason },
        ])
        toasts.push({
          severity: 'warn',
          summary,
          detail: lines.join('\n') || undefined,
          actions: ['openQueue'],
          life: NOT_ADDED_LIFE,
        })
        return
      }
      if (old !== null) {
        const session = editor.session
        const replaced = await queue.replace(old.id, snapshot(job))
        // The next change goes into the same job.
        if (editor.session === session) editor.queuedJobId = replaced.id
        toasts.push(updatedToast(replaced))
        return
      }
      const [added] = await queue.add([snapshot(job)])
      if (added?.state === 'failed') {
        toasts.push({
          severity: 'error',
          summary: t('shell.queue.addFailed'),
          detail: added.error ?? undefined,
        })
      } else if (added !== undefined) {
        toasts.push(queuedToast([added], 'files'))
      }
    } catch (error) {
      shown(error)
    } finally {
      busy.value = false
    }
  }

  /** The open job as the editor has it (with the user's edits); every other source drafted. */
  async function jobOf(entry: SourceEntry): Promise<Outcome> {
    const target = editor.target
    let job: JobSettings
    if (target?.kind === 'job' && target.sourceId === entry.id && editor.job !== null) {
      const found = blocker(editor.job)
      if (found !== null) return { entry, reason: lineReason(found) }
      job = editor.job
    } else {
      try {
        const draft = unwrap(
          await apiQuiet.POST('/api/jobs/draft', {
            body: { source_id: entry.id, preset_id: editor.presetId },
          }),
        )
        const error = firstError(draft.issues)
        if (error) return { entry, reason: error.message }
        job = draft.job
      } catch (error) {
        if (!(error instanceof ApiError)) throw error
        return { entry, reason: error.problem.title }
      }
    }
    if (!job.output?.path) return { entry, reason: t('shell.queue.noOutputPath') }
    return { entry, job: snapshot(job) }
  }

  async function addAll(): Promise<void> {
    if (!canAddAll.value) return
    busy.value = true
    try {
      await settled()
      const outcomes = await Promise.all(sources.entries.map((entry) => jobOf(entry)))
      const ready = outcomes.filter((outcome) => 'job' in outcome)
      const lines = outcomes.flatMap((outcome) =>
        'reason' in outcome
          ? [
              t('shell.queue.notAddedLine', {
                name: fileName(outcome.entry.path),
                reason: outcome.reason,
              }),
            ]
          : [],
      )
      let added: QueueJob[] = []
      if (ready.length > 0) {
        try {
          added = await queue.add(ready.map((outcome) => outcome.job))
        } catch (error) {
          shown(error)
          return
        }
      }
      for (const job of added) {
        if (job.state !== 'failed') continue
        lines.push(
          t('shell.queue.notAddedLine', {
            name: fileName(job.settings.source.path),
            reason: job.error ?? t('shell.queue.addFailed'),
          }),
        )
      }
      const accepted = added.filter((job) => job.state !== 'failed')
      if (accepted.length > 0) toasts.push(queuedToast(accepted, 'files'))
      if (lines.length > 0) {
        toasts.push({
          severity: 'warn',
          summary: t('shell.queue.notAdded', lines.length),
          detail: lines.join('\n'),
          life: NOT_ADDED_LIFE,
        })
      }
    } finally {
      busy.value = false
    }
  }

  return {
    canAdd,
    canAddOnly,
    canAddAll,
    canStart,
    busy: computed(() => busy.value || group.busy.value),
    activeGroup,
    updating,
    addLabel,
    queued,
    queuedLabel,
    changes: computed(() => changes.value),
    addCurrent,
    addGroup,
    dismissChanges: () => (changes.value = null),
    addOnly,
    addAll,
    start,
  }
}
