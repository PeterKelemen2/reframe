import { onScopeDispose, readonly, ref, watch } from 'vue'

/**
 * Shows the parts of a heavy view one after the other, with a paint and the waiting input between
 * them: a click that opens the view is answered at once, also while an encode takes every core.
 * `shown` counts up to `total()`; `finish` shows the rest now.
 */
export function useStages(total: () => number) {
  const shown = ref(0)
  let frame = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function stop(): void {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }

  function next(): void {
    stop()
    if (shown.value >= total()) return
    // The timer comes after the frame that the callback belongs to.
    frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        shown.value += 1
        next()
      })
    })
  }

  function finish(): void {
    stop()
    shown.value = Math.max(shown.value, total())
  }

  watch(total, next, { immediate: true })
  onScopeDispose(stop)

  return { shown: readonly(shown), finish }
}
