import {
  Copy,
  FolderOpen,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  ScrollText,
  Square,
  Trash2,
} from '@lucide/vue'
import type { Component } from 'vue'
import { useI18n } from 'vue-i18n'

import type { QueueJob } from '@/api/types'
import { useSystemStore } from '@/stores/system'

import type { JobAction } from './format'

export const ACTION_ICON: Record<JobAction, Component> = {
  start: Play,
  pause: Pause,
  resume: Play,
  cancel: Square,
  retry: RotateCcw,
  duplicate: Copy,
  edit: Pencil,
  remove: Trash2,
  log: ScrollText,
  reveal: FolderOpen,
}

/** The actions that a card keeps in its menu, after Move up and Move down. */
export const MENU_ACTIONS: ReadonlySet<JobAction> = new Set<JobAction>([
  'edit',
  'duplicate',
  'remove',
  'reveal',
])

/** The words of a job in the queue, the same in its row and on its card. */
export function useJobText() {
  const { t } = useI18n()
  const system = useSystemStore()

  /** An action's name with its job, for a screen reader. */
  function actionLabel(action: JobAction, name: string): string {
    switch (action) {
      case 'start':
        return t('queue.actions.start', { job: name })
      case 'pause':
        return t('queue.actions.pause', { job: name })
      case 'resume':
        return t('queue.actions.resume', { job: name })
      case 'cancel':
        return t('queue.actions.cancel', { job: name })
      case 'retry':
        return t('queue.actions.retry', { job: name })
      case 'duplicate':
        return t('queue.actions.duplicate', { job: name })
      case 'edit':
        return t('queue.actions.edit', { job: name })
      case 'remove':
        return t('queue.actions.remove', { job: name })
      case 'log':
        return t('queue.actions.log', { job: name })
      case 'reveal':
        return t('queue.actions.reveal', { job: name })
    }
  }

  function actionTip(action: JobAction): string {
    switch (action) {
      case 'start':
        return t('queue.actionTips.start')
      case 'pause':
        return t('queue.actionTips.pause')
      case 'resume':
        return t('queue.actionTips.resume')
      case 'cancel':
        return t('queue.actionTips.cancel')
      case 'retry':
        return t('queue.actionTips.retry')
      case 'duplicate':
        return t('queue.actionTips.duplicate')
      case 'edit':
        return t('queue.actionTips.edit')
      case 'remove':
        return t('queue.actionTips.remove')
      case 'log':
        return t('queue.actionTips.log')
      case 'reveal':
        return t('queue.actionTips.reveal')
    }
  }

  /**
   * What the job's video does, by label: its own encoder (not the preset's), a copy, or a
   * metadata edit.
   */
  function encoderName(job: QueueJob): string | null {
    if (job.settings.output?.edit_in_place) return t('queue.table.metadataEdit')
    const video = job.settings.video
    if (video === undefined) return null
    if (video.passthrough) return t('queue.table.videoCopy')
    return system.definitions?.video_encoders?.[video.encoder]?.label ?? video.encoder
  }

  /** What *edited in place* means for this job. */
  function inPlaceText(job: QueueJob): string {
    return t('queue.table.inPlaceTip', { path: job.settings.source.path })
  }

  return { actionLabel, actionTip, encoderName, inPlaceText }
}
