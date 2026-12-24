import type { Schemas } from '@/api/types'

type ToolBuildOffer = Schemas['ToolBuildOffer']
type ToolRelease = Schemas['ToolRelease']
type ToolBuildNote = Schemas['ToolBuildNote']

/** The hash that opens Settings with the list of the available builds open. */
export const AVAILABLE_HASH = '#tools-available'

/** A build that can be downloaded: an offered one or a listed release. */
export interface AvailableToolBuild {
  id: string
  version: string
  /** The offered build's name in the manifest (`default`) and its label; `null` for a release. */
  offer: { name: string; label: string } | null
  releaseVersion: string
  summary: string | null
  /** `YYYY-MM-DD`. */
  date: string | null
  /** Bytes of the archive; `null`: there is none for this computer. */
  size: number | null
  license: string
  notes: ToolBuildNote[]
  sourceLinks: string[]
  archiveUrl: string | null
  sha256: string | null
}

export function fromOffer(offer: ToolBuildOffer): AvailableToolBuild {
  return {
    id: offer.version,
    version: offer.version,
    offer: { name: offer.name, label: offer.label },
    releaseVersion: offer.release_version,
    summary: offer.summary,
    date: offer.date ?? null,
    size: offer.size ?? null,
    license: offer.license,
    // The summary of an offered build can hold the text of a note already.
    notes: (offer.notes ?? []).filter(
      (note) => note.nvenc_tested_driver || !offer.summary.includes(note.text),
    ),
    sourceLinks: offer.source_links ?? [],
    archiveUrl: offer.archive_url ?? null,
    sha256: offer.sha256 ?? null,
  }
}

export function fromRelease(release: ToolRelease): AvailableToolBuild {
  return {
    id: release.id,
    version: release.id,
    offer: null,
    releaseVersion: release.release_version,
    summary: null,
    date: release.date,
    size: release.size,
    license: release.license,
    notes: release.notes ?? [],
    sourceLinks: [],
    archiveUrl: release.archive_url,
    sha256: release.sha256,
  }
}

/** `n8.1.4-43-gfc652537fd-20261223` → `8.1.4` and `2026-12-23`; `null` for any other version. */
export function parseBuildVersion(version: string): { release: string; date: string } | null {
  const found = /^n(\d+(?:\.\d+)+)(?:-.+)?-(\d{4})(\d{2})(\d{2})$/.exec(version)
  if (found === null) return null
  const [, release = '', year, month, day] = found
  return { release, date: `${year}-${month}-${day}` }
}

/** `date` (`YYYY-MM-DD`) in the app's locale; the text itself when it is no date. */
export function formatDay(date: string, locale: string): string {
  const day = new Date(`${date}T00:00:00Z`)
  if (Number.isNaN(day.getTime())) return date
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(day)
}

function short(build: { version: string }): string {
  return parseBuildVersion(build.version)?.release ?? build.version
}

/**
 * A short name for each build by its id: the FFmpeg release (`8.1.4`), with the day where two
 * builds have the same release, and with the id where that is not enough.
 */
export function buildNames(
  builds: readonly { id: string; version: string }[],
  locale: string,
): Map<string, string> {
  const dated = (build: { version: string }) => {
    const parsed = parseBuildVersion(build.version)
    return parsed === null ? build.version : `${parsed.release} (${formatDay(parsed.date, locale)})`
  }
  const unique = (name: (build: { version: string }) => string, build: { version: string }) =>
    builds.filter((other) => name(other) === name(build)).length === 1
  return new Map(
    builds.map((build) => {
      if (unique(short, build)) return [build.id, short(build)]
      if (unique(dated, build)) return [build.id, dated(build)]
      return [build.id, build.version === build.id ? build.id : `${build.version} (${build.id})`]
    }),
  )
}
