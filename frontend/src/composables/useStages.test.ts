import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

import { useStages } from './useStages'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** One frame and the timer after it. */
const step = () => vi.advanceTimersByTime(17)

describe('useStages', () => {
  it('shows one part more after each frame, up to the total', async () => {
    const scope = effectScope()
    const total = ref(2)
    const { shown } = scope.run(() => useStages(() => total.value))!
    expect(shown.value).toBe(0)
    step()
    expect(shown.value).toBe(1)
    step()
    step()
    expect(shown.value).toBe(2)
    total.value = 3
    await nextTick()
    step()
    expect(shown.value).toBe(3)
    scope.stop()
  })

  it('shows the rest at once with finish', () => {
    const scope = effectScope()
    const { shown, finish } = scope.run(() => useStages(() => 5))!
    step()
    finish()
    expect(shown.value).toBe(5)
    scope.stop()
  })

  it('stops with its view', () => {
    const scope = effectScope()
    const { shown } = scope.run(() => useStages(() => 5))!
    scope.stop()
    step()
    expect(shown.value).toBe(0)
  })
})
