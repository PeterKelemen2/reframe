import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { deepFreeze } from '@/editor/patch'
import { sampleJob } from '@/editor/testing/samples'
import { useEditorStore } from '@/stores/editor'

import { mountShell } from './testing'
import UndoButtons from './UndoButtons.vue'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const button = (action: string) =>
  document.querySelector<HTMLButtonElement>(`[data-action="${action}"]`) as HTMLButtonElement

describe('the undo buttons', () => {
  it('are disabled with nothing to undo or redo, and undo and redo the editor', async () => {
    let editor: ReturnType<typeof useEditorStore> | undefined
    const result = await mountShell(UndoButtons, {
      setup: () => {
        editor = useEditorStore()
      },
    })
    mounted.push(result.wrapper)
    if (editor === undefined) throw new Error('no store')
    expect(button('undo').disabled).toBe(true)
    expect(button('redo').disabled).toBe(true)
    expect(button('undo').getAttribute('aria-label')).toBe('Undo')
    expect(button('undo').getAttribute('aria-keyshortcuts')).toBe('Control+Z')
    expect(button('redo').getAttribute('aria-keyshortcuts')).toBe('Control+Y')

    editor.target = { kind: 'job', sourceId: 's1', job: deepFreeze(sampleJob()) }
    editor.set('/video/encoder', 'libx264')
    await flushPromises()
    expect(button('undo').disabled).toBe(false)
    expect(button('redo').disabled).toBe(true)

    button('undo').click()
    await flushPromises()
    expect(editor.job?.video?.encoder).not.toBe('libx264')
    expect(button('undo').disabled).toBe(true)
    button('redo').click()
    await flushPromises()
    expect(editor.job?.video?.encoder).toBe('libx264')
  })
})
