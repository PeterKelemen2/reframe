import { useConfirm } from 'primevue/useconfirm'
import { shallowRef } from 'vue'

/** The group of the one dialog that asks every question of the queue view (`QueueConfirm`). */
export const QUEUE_CONFIRM = 'queue'

/** That dialog while the queue view shows it. */
export const queueDialog = shallowRef<{ visible: boolean } | null>(null)

export interface QueueQuestion {
  header: string
  message: string
  acceptLabel: string
  rejectLabel: string
  accept: () => void
  reject?: () => void
  /** Escape or the X closed the question. */
  onHide?: () => void
}

// Not PrimeVue's `close`: it drops the question at once, and an answer given while the dialog
// fades out then throws.
function close(): void {
  if (queueDialog.value !== null) queueDialog.value.visible = false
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

  return { ask, close }
}
