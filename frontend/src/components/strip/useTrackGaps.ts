import { computed, type ComputedRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { entryTracks, rowLabels } from '@/components/matrix/matrix'
import { useEditorStore } from '@/stores/editor'
import { useSourcesStore } from '@/stores/sources'

import { laneGaps } from './programme'

/** At most this many files are named; more are counted. */
const NAMED_GAPS = 2

export interface TrackGaps {
  /** By output track path (`audio[1]`), the labels of the group's other files without it. */
  gaps: ComputedRef<ReadonlyMap<string, string[]>>
  /** `not in E09`, or `not in 3 files`; `null` for a track every file has. */
  gapText: (path: string) => string | null
}

/**
 * The files of the edited group that lack each output track, from the last Check group. Empty
 * outside a group. The strip's lanes, the Summary's track rows and the track editors say it in
 * the same words.
 */
export function useTrackGaps(): TrackGaps {
  const { t } = useI18n()
  const editor = useEditorStore()
  const sources = useSourcesStore()

  const gaps = computed<ReadonlyMap<string, string[]>>(() => {
    const target = editor.target
    const resolution = editor.resolution
    if (target?.kind !== 'group' || editor.job === null || resolution === null) return new Map()
    const rows = resolution.rows ?? []
    const shownPath = sources.entries.find((entry) => entry.id === target.sourceId)?.path ?? null
    const labels = rowLabels(rows, resolution.group?.members ?? [])
    const byPath = new Map(rows.map((row, index) => [row.path, labels[index] ?? row.path]))
    return laneGaps(
      editor.job,
      resolution,
      shownPath,
      entryTracks(sources.entries),
      (path) => byPath.get(path) ?? path,
    )
  })

  function gapText(path: string): string | null {
    const lacking = gaps.value.get(path)
    if (lacking === undefined) return null
    return lacking.length > NAMED_GAPS
      ? t('strip.gaps.count', { n: lacking.length })
      : t('strip.gaps.named', { files: lacking.join(' ') })
  }

  return { gaps, gapText }
}
