import { nextTick, type Ref, watch, type WatchSource } from 'vue'

import { focusLost } from '@/components/shell/focus'
import { useQueueStore } from '@/stores/queue'

import { MENU_ACTIONS } from './useJobText'

/** A job's button and where it was: its job, its action, its place in the job and in the list. */
interface Place {
  jobId: string
  /** `null`: a fix of the job's problem. */
  name: string | null
  index: number
  row: number
}

const ACTION_BUTTON = 'button:is([data-action], [data-move])'
const OVERLAY = '[role="alertdialog"], [role="menu"]'

function buttonsOf(group: Element | undefined): HTMLButtonElement[] {
  return [...(group?.querySelectorAll<HTMLButtonElement>(ACTION_BUTTON) ?? [])]
}

function buttonName(button: Element): string | null {
  return button.getAttribute('data-action') ?? button.getAttribute('data-move')
}

function usable(button: HTMLButtonElement | undefined): button is HTMLButtonElement {
  return button !== undefined && !button.disabled
}

/** A second Enter must not land on Cancel or Remove: they can act at once. */
function harmless(button: HTMLButtonElement): boolean {
  const action = button.dataset.action
  return action !== undefined && action !== 'cancel' && action !== 'remove'
}

/** The button that stands for one the other layout has: a card keeps some actions in its menu. */
function standIn(name: string | null): string | null {
  if (name === 'more') return 'edit'
  if (name === 'up' || name === 'down') return 'more'
  return name !== null && (MENU_ACTIONS as ReadonlySet<string>).has(name) ? 'more' : null
}

/**
 * Keeps the focus on the jobs' buttons in `root`. A state change swaps a job's buttons (Pause for
 * Resume), a removal drops the job, and `changes` can also replace the table with the cards: when
 * the focused button goes away, the focus goes to the button that took its place.
 */
export function useJobFocus(root: Readonly<Ref<HTMLElement | null>>, changes: WatchSource[]) {
  const queue = useQueueStore()
  let focused: Place | null = null
  /** The button whose menu or question has the focus now. */
  let held: Place | null = null

  function groups(): Element[] {
    return [...(root.value?.querySelectorAll('[data-job]') ?? [])]
  }

  function find(jobId: string, name: string): HTMLButtonElement | undefined {
    const group = groups().find((found) => found.getAttribute('data-job') === jobId)
    return buttonsOf(group).find((button) => usable(button) && buttonName(button) === name)
  }

  function placeOf(button: Element | null | undefined): Place | null {
    if (!button || !root.value?.contains(button)) return null
    // The table shows a job's problem, with its fixes, outside the job's own row.
    const fixed = button.closest('[data-problem-of]')?.getAttribute('data-problem-of')
    const jobId = fixed ?? button.closest('[data-job]')?.getAttribute('data-job')
    const all = groups()
    const row = all.findIndex((found) => found.getAttribute('data-job') === jobId)
    if (!jobId || row < 0) return null
    if (fixed) return { jobId, name: null, index: 0, row }
    const index = buttonsOf(all[row]).indexOf(button as HTMLButtonElement)
    return index < 0 ? null : { jobId, name: buttonName(button), index, row }
  }

  function refocus(before: Place): void {
    const all = groups()
    const jobId = queue.replacementOf(before.jobId) ?? before.jobId
    const same = all.find((found) => found.getAttribute('data-job') === jobId)
    // A removed job's place goes to the job after it, else to the new last one.
    const buttons = buttonsOf(same ?? all[Math.min(before.row, all.length - 1)])
    const named = (name: string | null) =>
      buttons.find((button) => usable(button) && buttonName(button) === name)
    const other = standIn(before.name)
    const target =
      named(before.name) ??
      (other === null ? undefined : named(other)) ??
      // The job's new state brought its own action first (Resume for Pause, Retry for Cancel).
      (same === undefined
        ? undefined
        : buttons.find((button) => usable(button) && harmless(button))) ??
      buttons.slice(before.index).find(usable) ??
      buttons.slice(0, before.index).findLast(usable)
    if (target !== undefined) target.focus()
    else root.value?.querySelector<HTMLElement>('[data-state="empty"] a')?.focus()
  }

  watch(
    changes,
    () => {
      // The page still shows the jobs from before the change.
      focused = placeOf(document.activeElement)
      if (held !== null) held = placeOf(find(held.jobId, held.name ?? '')) ?? held
    },
    { flush: 'pre' },
  )

  watch(
    changes,
    async () => {
      const before = focused
      focused = null
      if (before === null || !focusLost()) return
      refocus(before)
      // PrimeVue's table renders its rows twice when it is mounted: the first ones go away.
      await nextTick()
      if (focusLost()) refocus(before)
    },
    { flush: 'post' },
  )

  /** A menu or question opens for this button and takes the focus. */
  function hold(jobId: string, name: string): void {
    held = placeOf(find(jobId, name)) ?? { jobId, name, index: 0, row: 0 }
  }

  /** The menu or question of `hold` closes: a focus that would go with it goes to its button. */
  async function release(jobId: string): Promise<void> {
    if (held?.jobId !== jobId) return
    await nextTick()
    const before = held
    // Another menu or question has opened meanwhile.
    if (before?.jobId !== jobId) return
    held = null
    // A closing overlay fades out with the focus still in it.
    if (focusLost() || document.activeElement?.closest(OVERLAY)) refocus(before)
  }

  /** Focuses the first of the job's buttons in `names` that can be used; `false` when none can. */
  function focusButton(jobId: string, names: string[]): boolean {
    for (const name of names) {
      const button = find(jobId, name)
      if (button === undefined) continue
      button.focus()
      return true
    }
    return false
  }

  return { hold, release, focusButton }
}

export type JobFocus = ReturnType<typeof useJobFocus>
