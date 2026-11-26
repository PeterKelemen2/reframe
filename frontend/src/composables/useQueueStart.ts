import { type ComputedRef, computed } from 'vue'

import { ApiError } from '@/api/client'
import { useQueueStore } from '@/stores/queue'

export interface QueueStart {
  /** Waiting jobs that a Start would hand to the runner. */
  canStart: ComputedRef<boolean>
  /** Starts the queue; a refusal is the API client's toast. */
  start(): Promise<void>
}

/** The queue's Start, shared by the status bar and the toast of an add. */
export function useQueueStart(): QueueStart {
  const queue = useQueueStore()
  const canStart = computed(
    () => queue.counts.waiting > 0 && !(queue.processing && queue.only === null),
  )

  async function start(): Promise<void> {
    try {
      await queue.start()
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
    }
  }

  return { canStart, start }
}
