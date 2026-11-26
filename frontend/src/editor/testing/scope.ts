import { vi } from 'vitest'

import { type ScopeChoice, useEditorStore } from '@/stores/editor'

/** Waits for a scope change; when it asks where the shown file's edits go, `choice` answers. */
export async function answered(change: Promise<unknown>, choice: ScopeChoice): Promise<void> {
  const editor = useEditorStore()
  let over = false
  const ending = change.finally(() => {
    over = true
  })
  await vi.waitFor(
    () => {
      if (!over && editor.scopeQuestion === null) throw new Error('no question yet')
    },
    { timeout: 15_000, interval: 20 },
  )
  if (editor.scopeQuestion !== null) editor.answerScope(choice)
  await ending
}
