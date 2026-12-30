/**
 * The folder of the pictures and the list of what is in it. Node runs this file as it is
 * (`cli.ts`), so it imports nothing that needs a build.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { PictureRecord, State } from './types.ts'

export const FOLDER = fileURLToPath(new URL('../.screens/', import.meta.url))

export type Part = 'before' | 'now' | 'diff'

type Named = Pick<PictureRecord, 'id' | 'project' | 'theme'>

export function pictureName({ id, project, theme }: Named): string {
  return `${project}-${theme}-${id}.png`
}

export function picturePath(folder: string, part: Part, record: Named): string {
  return join(folder, part, pictureName(record))
}

export function readState(folder: string): State {
  const file = join(folder, 'state.json')
  if (!existsSync(file)) return { version: 1, beforeBrowser: null, records: [] }
  return JSON.parse(readFileSync(file, 'utf8')) as State
}

export function writeState(folder: string, state: State): void {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'state.json'), `${JSON.stringify(state, null, 1)}\n`)
}

/**
 * The records after a run: `taken` replace their earlier ones, and what is not in `wanted` goes,
 * with its pictures.
 */
export function mergeRun(
  folder: string,
  state: State,
  taken: readonly PictureRecord[],
  wanted: ReadonlySet<string>,
): State {
  const byName = new Map(state.records.map((record) => [pictureName(record), record]))
  for (const record of taken) byName.set(pictureName(record), record)
  for (const [name] of byName) {
    if (wanted.has(name)) continue
    byName.delete(name)
    for (const part of ['before', 'now', 'diff'] as const) {
      rmSync(join(folder, part, name), { force: true })
    }
  }
  return { ...state, records: [...byName.values()] }
}

/** Why the pictures of `browser` cannot be compared with those kept, or null. */
export function otherBrowser(folder: string, browser: string): string | null {
  const { beforeBrowser } = readState(folder)
  const before = join(folder, 'before')
  if (beforeBrowser === null || beforeBrowser === browser) return null
  if (!existsSync(before) || readdirSync(before).length === 0) return null
  return (
    `The pictures to compare with are from ${beforeBrowser}, and this run uses ${browser}: ` +
    `fonts and edges differ between the two. To start again, remove ${before}`
  )
}

function none(problem: string): Kept {
  return { kept: 0, failed: [], problem }
}

export interface Kept {
  kept: number
  /** The names of the pictures that are not kept, because their screen failed. */
  failed: string[]
  problem: string | null
}

/** Makes the last pictures, or those of the screens `ids`, the ones to compare with. */
export function keep(folder: string, ids: readonly string[]): Kept {
  const state = readState(folder)
  const chosen = state.records.filter((record) => ids.length === 0 || ids.includes(record.id))
  const known = new Set(state.records.map((record) => record.id))
  const unknown = ids.filter((id) => !known.has(id))
  if (unknown.length > 0) return none(`No picture of ${unknown.join(', ')}`)
  if (chosen.length === 0) return none('There are no pictures yet: run scripts/screenshots.sh')
  const good = chosen.filter((record) => record.status !== 'failed')
  const browsers = new Set(good.map((record) => record.browser))
  if (ids.length > 0 && state.beforeBrowser !== null) browsers.add(state.beforeBrowser)
  if (browsers.size > 1) {
    return none(`The pictures are from different browsers: ${[...browsers].join(', ')}`)
  }

  mkdirSync(join(folder, 'before'), { recursive: true })
  for (const record of good) {
    copyFileSync(picturePath(folder, 'now', record), picturePath(folder, 'before', record))
    rmSync(picturePath(folder, 'diff', record), { force: true })
    record.status = 'same'
  }
  if (ids.length === 0) {
    const names = new Set(state.records.map(pictureName))
    for (const name of readdirSync(join(folder, 'before'))) {
      if (!names.has(name)) rmSync(join(folder, 'before', name))
    }
  }
  const [browser = state.beforeBrowser] = browsers
  writeState(folder, { ...state, beforeBrowser: browser })
  const failed = chosen.filter((record) => record.status === 'failed').map(pictureName)
  return { kept: good.length, failed, problem: null }
}
