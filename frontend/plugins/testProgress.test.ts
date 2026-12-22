import { describe, expect, it } from 'vitest'
import type { TestSpecification } from 'vitest/node'

import { TestProgress } from './testProgress'

describe('the test progress for agents', () => {
  it('prints the start, then one line in ten seconds, and always the end', () => {
    const lines: string[] = []
    let now = 0
    const progress = new TestProgress(
      (line) => lines.push(line),
      () => now,
    )
    const finish = (state: 'passed' | 'failed', at: number) => {
      now = at
      progress.onTestModuleEnd({ state: () => state })
    }
    progress.onTestRunStart(Array.from({ length: 4 }, () => ({}) as TestSpecification))
    finish('passed', 4_000)
    finish('failed', 12_000)
    finish('passed', 13_000)
    finish('passed', 14_000)
    expect(lines).toEqual([
      '[progress] 0 of 4 test files, 0 failed, 0 s',
      '[progress] 2 of 4 test files, 1 failed, 12 s',
      '[progress] 4 of 4 test files, 1 failed, 14 s',
    ])
  })
})
