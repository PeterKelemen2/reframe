import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import { ApiError } from '@/api/client'
import type { QueueJob } from '@/api/types'
import { focusWorkspace } from '@/components/shell/focus'
import { platform } from '@/platform'
import { useEditorStore } from '@/stores/editor'
import { useQueueStore } from '@/stores/queue'
import { SourceOpenError } from '@/stores/sources'
import { useSystemStore } from '@/stores/system'
import { TaskLostError } from '@/stores/tasks'
import { useUiStore } from '@/stores/ui'

import { useQueueConfirm } from './confirm'
import {
  canMove,
  isHeld,
  type JobAction,
  jobActions,
  type LiveColumns,
  liveColumns,
  moveTarget,
  outputPath,
} from './format'
import { identityLine } from './identity'
import type { JobFocus } from './useJobFocus'

/** A job as the table's row and the card show it. */
export interface JobRow {
  job: QueueJob
  index: number
  /** Its place in the queue matters: it has *Move up* and *Move down*. */
  movable: boolean
  /** The place *Move up* and *Move down* give it; `null`: it cannot move that way. */
  up: number | null
  down: number | null
  actions: JobAction[]
  live: LiveColumns
  identity: string
  /** It has an error or issues to show under it. */
  problem: boolean
}

function encodes(job: QueueJob | undefined): boolean {
  return job?.state === 'running' || job?.state === 'paused'
}

function cancellable(job: QueueJob | undefined): boolean {
  return job?.state === 'waiting' || encodes(job)
}

/** The queue's jobs as rows. */
export function useJobRows() {
  const { t, n } = useI18n()
  const queue = useQueueStore()
  // Reveal is the desktop app's; the web platform has no file manager to open.
  const canReveal = platform.kind === 'desktop'
  return computed<JobRow[]>(() =>
    queue.jobs.map((job, index) => ({
      job,
      index,
      movable: canMove(job),
      up: moveTarget(queue.jobs, index, -1),
      down: moveTarget(queue.jobs, index, 1),
      actions: jobActions(job, canReveal, isHeld(job, queue.processing, queue.only)),
      live: liveColumns(job, t, n),
      identity: identityLine(job),
      problem: Boolean(job.error) || (job.state === 'failed' && (job.issues ?? []).length > 0),
    })),
  )
}

/** The API client has shown the problem as a toast. */
async function run(action: () => Promise<unknown>): Promise<void> {
  try {
    await action()
  } catch (error) {
    if (!(error instanceof ApiError)) throw error
  }
}

/** What the buttons of a job do. */
export function useJobActions(focus: JobFocus, openLog: (id: string, opener: HTMLElement) => void) {
  const { t } = useI18n()
  const queue = useQueueStore()
  const editor = useEditorStore()
  const ui = useUiStore()
  const system = useSystemStore()
  const router = useRouter()
  const { ask, close } = useQueueConfirm()

  /** The job being loaded into the editor. */
  const editing = ref<string | null>(null)
  /** The job that the question on screen is about. */
  let asked: string | null = null

  /** Loads the job into the editor; `path`: the field to show there (its tab opens). */
  async function edit(job: QueueJob, path?: string): Promise<void> {
    if (editing.value !== null) return
    editing.value = job.id
    try {
      await editor.loadJob(job.settings, job.id)
      await router.push({ name: 'workspace' })
      await nextTick()
      focusWorkspace()
      if (path !== undefined) ui.reveal(path)
    } catch (error) {
      // The source could not be opened; the reason is a toast already.
      const shown =
        error instanceof ApiError ||
        error instanceof SourceOpenError ||
        error instanceof TaskLostError
      if (!shown) throw error
    } finally {
      editing.value = null
    }
  }

  function questionEnded(jobId: string): void {
    asked = null
    void focus.release(jobId)
  }

  /** Cancels a waiting job at once; an encode that would start again from the beginning asks. */
  function cancel(job: QueueJob): void {
    // Without the live connection a job shown as waiting can be at work.
    if (!encodes(job) && system.connection === 'open') {
      void run(() => queue.cancel(job.id))
      return
    }
    asked = job.id
    focus.hold(job.id, 'cancel')
    ask({
      header: t('queue.cancelJob.title'),
      message: t('queue.cancelJob.message', { job: identityLine(job) }),
      acceptLabel: t('queue.cancelJob.accept'),
      rejectLabel: t('queue.cancelJob.reject'),
      accept: () => {
        questionEnded(job.id)
        if (cancellable(queue.byId(job.id))) void run(() => queue.cancel(job.id))
      },
      reject: () => questionEnded(job.id),
      onHide: () => questionEnded(job.id),
    })
  }

  // The job ended or left the queue by itself: there is nothing left to cancel.
  watch(
    () => queue.jobs,
    () => {
      if (asked === null || cancellable(queue.byId(asked))) return
      const jobId = asked
      close()
      questionEnded(jobId)
    },
    { flush: 'post' },
  )

  function act(action: JobAction, job: QueueJob, button: HTMLElement): void {
    switch (action) {
      case 'start':
        void run(() => queue.start([job.id]))
        return
      case 'pause':
        void run(() => queue.pause(job.id))
        return
      case 'resume':
        void run(() => queue.resume(job.id))
        return
      case 'cancel':
        cancel(job)
        return
      case 'retry':
        void run(() => queue.retry(job.id))
        return
      case 'duplicate':
        void run(() => queue.duplicate(job.id))
        return
      case 'remove':
        void run(() => queue.remove(job.id))
        return
      case 'edit':
        void edit(job)
        return
      case 'log':
        openLog(job.id, button)
        return
      case 'reveal': {
        const path = outputPath(job)
        if (path !== null) void platform.revealInFolder(path)
        return
      }
    }
  }

  function reorder(ids: string[]): Promise<void> {
    return run(() => queue.reorder(ids))
  }

  /** Up or down past the next job that can move; the focus stays on the moved job's button. */
  async function move(row: JobRow, way: 'up' | 'down'): Promise<void> {
    const to = row[way]
    const other = to === null ? undefined : queue.jobs[to]
    if (other === undefined) return
    const { id } = row.job
    // The two jobs swap the places they had among themselves; the others do not move.
    const done = reorder(way === 'up' ? [id, other.id] : [other.id, id])
    await nextTick()
    focus.focusButton(id, [way, way === 'up' ? 'down' : 'up', 'more'])
    await done
  }

  return { editing, act, edit, move, reorder }
}
