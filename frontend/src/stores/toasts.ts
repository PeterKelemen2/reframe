import { defineStore } from 'pinia'
import { ref } from 'vue'

export type ToastSeverity = 'success' | 'info' | 'warn' | 'error' | 'secondary'

/**
 * A button of a toast: `start` starts the queue, `openQueue` opens the Queue view, `undo` takes
 * the toast's `jobs` out of the queue.
 */
export type ToastAction = 'start' | 'openQueue' | 'undo'

export interface Toast {
  id: number
  severity: ToastSeverity
  /** Already translated. */
  summary: string
  detail?: string
  /** A file or folder the toast is about, shown as a value under the detail. */
  path?: string
  /**
   * Each closes the toast; `start` shows only while a Start would start something, `undo` only
   * while one of `jobs` still waits.
   */
  actions?: ToastAction[]
  /** The ids of the jobs the toast is about: those that still wait are what `undo` removes. */
  jobs?: string[]
  /** Milliseconds; none: stays until closed. */
  life?: number
}

/**
 * Toasts from code that is not a component (the API client, event handlers). The shell shows
 * each one with PrimeVue's toast and then calls `dismiss`.
 */
export const useToastStore = defineStore('toasts', () => {
  const items = ref<Toast[]>([])
  let next = 1

  function push(toast: Omit<Toast, 'id'>): number {
    const id = next++
    items.value.push({ ...toast, id })
    return id
  }

  function dismiss(id: number): void {
    items.value = items.value.filter((toast) => toast.id !== id)
  }

  return { items, push, dismiss }
})
