import type { Plugin } from 'vite'
import type { Reporter, TestModule, TestSpecification } from 'vitest/node'

const EVERY_MS = 10_000

/** Prints how many test files are done, at most once in ten seconds. */
export class TestProgress implements Reporter {
  private total = 0
  private done = 0
  private failed = 0
  private started = 0
  private printed = 0

  constructor(
    private readonly print: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
    private readonly now: () => number = Date.now,
  ) {}

  onTestRunStart(specifications: readonly TestSpecification[]): void {
    this.total = specifications.length
    this.done = 0
    this.failed = 0
    this.started = this.now()
    this.report()
  }

  onTestModuleEnd(testModule: Pick<TestModule, 'state'>): void {
    this.done += 1
    if (testModule.state() === 'failed') this.failed += 1
    if (this.done === this.total || this.now() - this.printed >= EVERY_MS) this.report()
  }

  private report(): void {
    this.printed = this.now()
    const seconds = Math.round((this.printed - this.started) / 1000)
    this.print(
      `[progress] ${this.done} of ${this.total} test files, ${this.failed} failed, ${seconds} s`,
    )
  }
}

/**
 * Adds {@link TestProgress} to Vitest's `minimal` reporter, its default for a coding agent: that
 * one prints nothing until a file fails.
 */
export function testProgressPlugin(): Plugin {
  return {
    name: 'reframe-test-progress',
    configureVitest({ vitest }) {
      const { reporters } = vitest.config
      const minimal = reporters.some((entry) => Array.isArray(entry) && entry[0] === 'minimal')
      // Every test project calls this hook.
      const added = reporters.some((entry) => entry instanceof TestProgress)
      if (minimal && !added) reporters.push(new TestProgress())
    },
  }
}
