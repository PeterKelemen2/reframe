import { computed, type ComputedRef } from 'vue'

import { fileName } from '@/components/shell/format'
import { panelItems } from '@/components/sources/panel'
import { useEditorStore } from '@/stores/editor'
import { useSourcesStore } from '@/stores/sources'

/** While the edited group's edits go to the shown file only: that file, as the sources label it. */
export interface FileOnly {
  /** `E05`, or the file name when the file has no episode. */
  label: string
  /** The group's other files, which the edits leave as they are. */
  others: number
}

export function useFileOnly(): ComputedRef<FileOnly | null> {
  const editor = useEditorStore()
  const sources = useSourcesStore()
  return computed(() => {
    const target = editor.target
    if (target?.kind !== 'group' || target.scope !== 'file') return null
    const group = panelItems(sources.entries, sources.grouping).find(
      (item) => item.kind === 'group' && item.group.id === target.groupId,
    )
    const rows = group?.kind === 'group' ? group.rows : []
    const row = rows.find((found) => found.entry.id === target.sourceId)
    const path = sources.entries.find((entry) => entry.id === target.sourceId)?.path
    return {
      label: row?.label ?? (path === undefined ? '' : fileName(path)),
      others: Math.max(rows.length - 1, 0),
    }
  })
}
