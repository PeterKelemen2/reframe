import { Check, EqualApproximately, Minus, TriangleAlert, X } from '@lucide/vue'
import type { Component } from 'vue'

import type {
  AudioStream,
  GroupMember,
  JsonPatchOp,
  MatrixColumn,
  Resolution,
  Severity,
  SourceEntry,
  SubtitleStream,
  TrackMatch,
  ValidationIssue,
} from '@/api/types'
import { channelsText, type SourceStream, streamLanguage } from '@/components/media/streams'
import { fileName } from '@/components/shell/format'
import { episodeLabels } from '@/components/sources/panel'

/** A cell's mark, as `reframe batch` prints it. */
export const MATCH_MARK: Record<TrackMatch['status'], string> = {
  exact: '✓',
  relaxed: '≈',
  ambiguous: '≈',
  missing: '✗',
  skipped: '–',
}

export const ROW_MARK: Record<Resolution['status'], string> = { ok: '✓', warning: '⚠', error: '✗' }

/** The drawn icons of the marks; the glyph stays in `data-mark` for tests and the CLI's words. */
export const MATCH_ICON: Record<TrackMatch['status'], Component> = {
  exact: Check,
  relaxed: EqualApproximately,
  ambiguous: EqualApproximately,
  missing: X,
  skipped: Minus,
}

export const ROW_ICON: Record<Resolution['status'], Component> = {
  ok: Check,
  warning: TriangleAlert,
  error: X,
}

/** The parsed-name fields the naming column shows and edits. */
export const NAME_FIELDS = ['name', 'season', 'episode', 'sub_title', 'year'] as const
export type NameField = (typeof NAME_FIELDS)[number]

export function matchOf(row: Resolution, column: MatrixColumn): TrackMatch | undefined {
  return row.matches?.find((match) => match.kind === column.kind && match.rule === column.rule)
}

/** Row labels as the sources panel has them; a file that is no member is named by its file. */
export function rowLabels(rows: readonly Resolution[], members: readonly GroupMember[]): string[] {
  const labels = episodeLabels(members)
  const byPath = new Map(members.map((member, index) => [member.path, labels[index]]))
  return rows.map((row) => byPath.get(row.path) ?? fileName(row.path))
}

const RANK: Record<Severity, number> = { error: 0, warning: 1, info: 2 }
const NO_PROBLEM = 3

/** Issues of the output name: collisions and an existing output are checked on `output.path`. */
export function nameIssues(row: Resolution) {
  return (row.issues ?? []).filter((issue) => issue.path.startsWith('output'))
}

function issueKey(issue: ValidationIssue): string {
  return [issue.severity, issue.code, issue.path, issue.message].join('\0')
}

/** An issue that (nearly) every file of the group has, shown once. */
export interface SharedIssue {
  issue: ValidationIssue
  /** The resolved files without it: a file that lacks the track, for one. */
  without: string[]
}

const UNDETECTED_CROP = 'dimensions.crop_not_detected'

/**
 * The rows without the note that crop detection did not run: a group's files are measured when
 * the group is queued (and the shown one at once), so the note is true only of this resolve and
 * would contradict the Dimensions tab.
 */
export function withoutUndetectedCrop(rows: readonly Resolution[]): Resolution[] {
  return rows.map((row) =>
    row.issues?.some((issue) => issue.code === UNDETECTED_CROP)
      ? { ...row, issues: row.issues.filter((issue) => issue.code !== UNDETECTED_CROP) }
      : row,
  )
}

/**
 * The issues that every resolved file has, word for word on the same field, or all but a
 * quarter of them (a file without the track has no issue of it), in the order the files have
 * them. None with fewer than two resolved files.
 */
export function sharedIssues(rows: readonly Resolution[]): SharedIssue[] {
  const resolved = rows.filter((row) => row.job != null)
  if (resolved.length < 2) return []
  const found = new Map<string, { issue: ValidationIssue; paths: Set<string> }>()
  for (const row of resolved) {
    for (const issue of row.issues ?? []) {
      const key = issueKey(issue)
      const entry = found.get(key) ?? { issue, paths: new Set<string>() }
      entry.paths.add(row.path)
      found.set(key, entry)
    }
  }
  return [...found.values()]
    .filter(({ paths }) => paths.size >= 2 && (resolved.length - paths.size) * 4 <= resolved.length)
    .map(({ issue, paths }) => ({
      issue,
      without: resolved.filter((row) => !paths.has(row.path)).map((row) => row.path),
    }))
}

/** The issues of `row` that are not among `shared`. */
export function ownIssues(row: Resolution, shared: readonly SharedIssue[]): ValidationIssue[] {
  const keys = new Set(shared.map(({ issue }) => issueKey(issue)))
  return (row.issues ?? []).filter((issue) => !keys.has(issueKey(issue)))
}

/** A row's mark from its own issues; a difference from the shown file is a warning. */
export function ownStatus(
  row: Resolution,
  own: readonly ValidationIssue[],
  differs: boolean,
): Resolution['status'] {
  if (row.job == null || own.some((issue) => issue.severity === 'error')) return 'error'
  if (differs || own.some((issue) => issue.severity === 'warning')) return 'warning'
  return 'ok'
}

/** Fields that one show and season share: a file with another value stands out. */
const COMMON_FIELDS: readonly NameField[] = ['name', 'season', 'year']

function fieldText(row: Resolution, field: NameField): string | null {
  const value = row.naming?.fields?.[field]
  return value === null || value === undefined ? null : String(value)
}

/**
 * By row path, the name fields worth a look: one corrected by hand, one this file lacks while
 * another has it, and a name, season or year other than most files'. Rows without one are
 * left out.
 */
export function notableFields(rows: readonly Resolution[]): Map<string, Set<NameField>> {
  const named = rows.filter((row) => row.naming != null)
  const usual = new Map<NameField, string | null>()
  for (const field of COMMON_FIELDS) {
    const counts = new Map<string | null, number>()
    for (const row of named) {
      const value = fieldText(row, field)
      counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    const [best] = [...counts].toSorted((a, b) => b[1] - a[1])
    usual.set(field, best?.[0] ?? null)
  }
  const anyHas = new Set(
    NAME_FIELDS.filter((field) => named.some((row) => fieldText(row, field) !== null)),
  )
  const found = new Map<string, Set<NameField>>()
  for (const row of named) {
    const corrected = Object.keys(row.job?.output?.naming?.field_overrides ?? {})
    const fields = new Set<NameField>(
      NAME_FIELDS.filter(
        (field) =>
          corrected.includes(field) ||
          (fieldText(row, field) === null && anyHas.has(field)) ||
          (usual.has(field) && fieldText(row, field) !== usual.get(field)),
      ),
    )
    if (fields.size > 0) found.set(row.path, fields)
  }
  return found
}

/** How bad a cell is, for sorting: an error first, then a warning, then the rest. */
export function cellRank(row: Resolution, column: MatrixColumn): number {
  if (row.job == null) return RANK.error
  if (column.kind === 'name') {
    return Math.min(NO_PROBLEM, ...nameIssues(row).map((issue) => RANK[issue.severity]))
  }
  if (column.kind === 'video') return NO_PROBLEM
  const severity = matchOf(row, column)?.severity
  return severity == null ? NO_PROBLEM : RANK[severity]
}

/**
 * The rows sorted by one column's status (`column` an index into the columns), or in episode
 * order (`null`); rows of one status keep their episode order.
 */
export function sortRows<
  T extends { row: Resolution; differences?: readonly (CellDifference | null)[] },
>(rows: readonly T[], columns: readonly MatrixColumn[], column: number | null, order: 1 | -1): T[] {
  const sorting = column === null ? undefined : columns[column]
  if (column === null || sorting === undefined) {
    return order === 1 ? [...rows] : rows.toReversed()
  }
  // A cell that differs from the shown file's is a warning.
  const rank = (item: T) =>
    item.differences?.[column]
      ? Math.min(RANK.warning, cellRank(item.row, sorting))
      : cellRank(item.row, sorting)
  return rows.toSorted((a, b) => order * (rank(a) - rank(b)))
}

/** The file's override picks the track of this rule by hand (or no track). */
export function pickedByHand(
  override: readonly JsonPatchOp[] | undefined,
  kind: 'audio' | 'subtitle',
  rule: number,
): boolean {
  const selector = `/${kind}_rules/${rule}/selector`
  return (override ?? []).some((op) => op.path === selector || op.path.startsWith(`${selector}/`))
}

/** A language tag as a person reads it: `English` for `eng`. */
export type LanguageName = (tag: string | null) => string

/** `#2 · English · DTS-HD MA 5.1 · English Dub`: a track by its absolute stream index. */
export function trackText(stream: AudioStream | SubtitleStream, name: LanguageName): string {
  const codec = stream.display_codec || stream.codec || null
  const format =
    stream.kind === 'audio' ? [codec, channelsText(stream)].filter(Boolean).join(' ') : codec
  return [`#${stream.index}`, name(streamLanguage(stream)), format, stream.title]
    .filter((part) => part !== null && part !== undefined && part !== '')
    .join(' · ')
}

/** `English AC-3 2.0 “Commentary”`: a track as a sentence names it. */
export function trackLabel(stream: SourceStream, name: LanguageName): string {
  const codec = stream.display_codec || stream.codec || null
  const format =
    stream.kind === 'audio' ? [codec, channelsText(stream)].filter(Boolean).join(' ') : codec
  const title = stream.title ? `“${stream.title}”` : null
  return [name(streamLanguage(stream)), format, title].filter(Boolean).join(' ')
}

/**
 * `English Commentary`: a track by its title, else by its format. A title that names the
 * language already (`English Dub`) stands alone.
 */
export function trackShort(stream: SourceStream, name: LanguageName): string {
  if (!stream.title) return trackLabel(stream, name)
  const language = name(streamLanguage(stream))
  return stream.title.toLowerCase().includes(language.toLowerCase())
    ? stream.title
    : `${language} ${stream.title}`
}

/** How the tracks a cell took differ from those of the shown file's cell. */
export interface CellDifference {
  /** Tracks of this file without a counterpart in the shown file's cell. */
  extra: SourceStream[]
  /** Tracks of the shown file's cell without a counterpart here. */
  absent: SourceStream[]
}

// Heuristic roles vary per episode, so the group's fingerprint leaves them out too.
function roles(stream: SourceStream): string {
  return (stream.roles ?? [])
    .filter((role) => role.evidence !== 'heuristic')
    .map((role) => role.role)
    .toSorted()
    .join(',')
}

function sameTrack(stream: SourceStream): string {
  const channels = stream.kind === 'audio' ? stream.channels : ''
  const language = streamLanguage(stream) ?? 'und'
  return [stream.kind, language, stream.codec, channels, roles(stream)].join('\0')
}

function sameTrackAndTitle(stream: SourceStream): string {
  return [sameTrack(stream), stream.display_codec, stream.title].join('\0')
}

/**
 * The tracks of `taken` and `shown` paired: first those that also share their title and format,
 * then those of one language, codec, channel count and role. `null` when each has its pair.
 */
export function trackDifference(
  taken: readonly SourceStream[],
  shown: readonly SourceStream[],
): CellDifference | null {
  const extra = [...taken]
  let absent = [...shown]
  for (const key of [sameTrackAndTitle, sameTrack]) {
    absent = absent.filter((stream) => {
      const at = extra.findIndex((other) => key(other) === key(stream))
      if (at === -1) return true
      extra.splice(at, 1)
      return false
    })
  }
  return extra.length === 0 && absent.length === 0 ? null : { extra, absent }
}

/** The tracks of `tracks` that `match` took, in its order. */
export function takenStreams(
  match: TrackMatch | undefined,
  tracks: readonly SourceStream[],
): SourceStream[] {
  return (match?.streams ?? []).flatMap((index) => tracks.filter((track) => track.index === index))
}

/** The audio or subtitle tracks of the file at `path`; `null` when its source is not known. */
export type TracksOf = (path: string, kind: 'audio' | 'subtitle') => SourceStream[] | null

export function entryTracks(entries: readonly SourceEntry[]): TracksOf {
  const byPath = new Map(entries.map((entry) => [entry.path, entry]))
  return (path, kind) => {
    const source = byPath.get(path)?.source
    if (!source) return null
    return (kind === 'audio' ? source.audio : source.subtitles) ?? []
  }
}

/**
 * By row path, one entry per column: how the cell differs from the same cell of `shownPath`, the
 * file the editor shows; `null` where it does not. Rows without a difference are left out. A
 * missing or skipped match shows that its track is absent already, and gets none.
 */
export function differencesFrom(
  rows: readonly Resolution[],
  columns: readonly MatrixColumn[],
  shownPath: string | null,
  tracksOf: TracksOf,
): Map<string, (CellDifference | null)[]> {
  const found = new Map<string, (CellDifference | null)[]>()
  const shown = rows.find((row) => row.path === shownPath)
  if (shown === undefined) return found
  for (const row of rows) {
    if (row === shown || row.job == null) continue
    const cells = columns.map((column) => {
      if (column.kind !== 'audio' && column.kind !== 'subtitle') return null
      const match = matchOf(row, column)
      const theirs = matchOf(shown, column)
      if (match === undefined || theirs === undefined) return null
      if (match.status === 'missing' || match.status === 'skipped') return null
      const tracks = tracksOf(row.path, column.kind)
      const shownTracks = tracksOf(shown.path, column.kind)
      if (tracks === null || shownTracks === null) return null
      return trackDifference(takenStreams(match, tracks), takenStreams(theirs, shownTracks))
    })
    if (cells.some((cell) => cell !== null)) found.set(row.path, cells)
  }
  return found
}

/** A file's differences over every column, each track once. */
export function rowDifference(cells: readonly (CellDifference | null)[]): CellDifference {
  const extra = new Map<string, SourceStream>()
  const absent = new Map<string, SourceStream>()
  for (const cell of cells) {
    for (const stream of cell?.extra ?? []) extra.set(`${stream.kind}${stream.index}`, stream)
    for (const stream of cell?.absent ?? []) absent.set(`${stream.kind}${stream.index}`, stream)
  }
  return { extra: [...extra.values()], absent: [...absent.values()] }
}
