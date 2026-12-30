import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type {
  FullConfig,
  Reporter,
  Suite,
  TestCase,
  TestError,
  TestResult,
} from '@playwright/test/reporter'

import type { Taken } from './capture'
import { projectsOf, SHOTS, THEMES } from './catalogue'
import { galleryPage } from './galleryPage'
import { FOLDER, mergeRun, pictureName, picturePath, readState, writeState } from './records'
import type { PictureRecord, Project, Status } from './types'

const LISTED = 40
const PROGRESS_MS = 10_000
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

function git(...args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

/** The names of all pictures that the catalogue asks for. */
function wantedNames(): Set<string> {
  return new Set(
    SHOTS.flatMap((shot) =>
      projectsOf(shot).flatMap((project) =>
        (shot.themes ?? THEMES).map((theme) => pictureName({ id: shot.id, project, theme })),
      ),
    ),
  )
}

/** The lines of an error that say what happened, without the code around it. */
function firstLines({ message = 'unknown error' }: TestError): string {
  const lines = message
    .replaceAll(ANSI, '')
    .split('\n')
    .filter((line) => line.trim() !== '')
  return lines.slice(0, 8).join('\n')
}

/** Records what each test took, prints the progress and the result, and writes the page. */
export default class Gallery implements Reporter {
  private readonly taken: PictureRecord[] = []
  private readonly commit = git('rev-parse', '--short', 'HEAD')
  private readonly dirty = git('status', '--porcelain') !== ''
  private readonly browser = process.env.REFRAME_SCREENS_BROWSER ?? 'host'
  private total = 0
  private done = 0
  private printed = Date.now()

  onBegin(_config: FullConfig, suite: Suite): void {
    this.total = suite.allTests().length
    process.stdout.write(`${this.total} screens\n`)
  }

  onError(error: TestError): void {
    process.stdout.write(`${firstLines(error)}\n`)
  }

  onStdOut(chunk: string | Buffer): void {
    process.stdout.write(chunk)
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    // Ctrl+C: nothing is known about this screen.
    if (result.status === 'interrupted') return
    this.done += 1
    const project = test.parent.project()?.name as Project
    const group = test.annotations.find((note) => note.type === 'group')?.description ?? ''
    const common = {
      id: test.title,
      group,
      project,
      takenAt: result.startTime.toISOString(),
      commit: this.commit,
      dirty: this.dirty,
      browser: this.browser,
    }
    const taken = result.attachments
      .filter((attachment) => attachment.name === 'taken')
      .map((attachment) => JSON.parse(String(attachment.body)) as Taken)
    // A changed picture is a failed assertion too, and no failure of the screen.
    const failures = result.errors.filter((error) => !error.message?.includes('toMatchSnapshot'))
    if (failures.length > 0 || result.status === 'timedOut') {
      const error = failures.length > 0 ? failures.map(firstLines).join('\n') : result.status
      process.stdout.write(`FAILED ${project} ${test.title}\n${error}\n`)
      const shot = SHOTS.find(({ id }) => id === test.title)
      for (const theme of shot?.themes ?? THEMES) {
        const picture = taken.find((one) => one.theme === theme)
        const { width, height, cut } = picture ?? { width: 0, height: 0, cut: false }
        this.taken.push({ ...common, theme, width, height, cut, status: 'failed', error })
      }
    } else {
      this.taken.push(...taken.map((picture) => Object.assign({}, common, picture)))
    }
    if (Date.now() - this.printed > PROGRESS_MS) {
      this.printed = Date.now()
      process.stdout.write(`${this.done} of ${this.total}\n`)
    }
  }

  async onEnd(): Promise<void> {
    if (this.taken.length === 0) return
    const state = mergeRun(FOLDER, readState(FOLDER), this.taken, wantedNames())
    writeState(FOLDER, state)
    const page = join(FOLDER, 'index.html')
    writeFileSync(page, await galleryPage(state))

    const of = (status: Status) => this.taken.filter((record) => record.status === status)
    const counts = (['same', 'slight', 'changed', 'new', 'failed'] as const)
      .map((status) => `${of(status).length} ${status}`)
      .join(', ')
    const lines = [`${this.taken.length} pictures: ${counts}`]
    const differ = [...of('changed'), ...of('slight')]
    for (const record of differ.slice(0, LISTED)) {
      lines.push(`${record.status} ${picturePath(FOLDER, 'now', record)}`)
      if (record.status === 'changed') lines.push(`  ${picturePath(FOLDER, 'diff', record)}`)
    }
    if (differ.length > LISTED) lines.push(`and ${differ.length - LISTED} more, in the page`)
    lines.push(`The page: ${page}`)
    process.stdout.write(`${lines.join('\n')}\n`)
  }
}
