import { useConfirm } from 'primevue/useconfirm'

/** The group of the one dialog that asks every question of the queue view (`QueueConfirm`). */
export const QUEUE_CONFIRM = 'queue'

export interface QueueQuestion {
  header: string
  message: string
  acceptLabel: string
  rejectLabel: string
  accept: () => void
}

/** Asks before something that cannot be undone; the focus starts on the answer that keeps it. */
export function useQueueConfirm() {
  const confirm = useConfirm()

  function ask(question: QueueQuestion): void {
    confirm.require({
      ...question,
      group: QUEUE_CONFIRM,
      acceptProps: { severity: 'danger' },
      rejectProps: { severity: 'secondary', outlined: true },
      defaultFocus: 'reject',
    })
  }

  return { ask, close: () => confirm.close() }
}
