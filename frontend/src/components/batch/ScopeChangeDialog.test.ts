import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { mountShell } from '@/components/shell/testing'
import { type ScopeQuestion, useEditorStore } from '@/stores/editor'

import ScopeChangeDialog from './ScopeChangeDialog.vue'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function mountDialog(question: ScopeQuestion) {
  let editor: ReturnType<typeof useEditorStore> | undefined
  const result = await mountShell(ScopeChangeDialog, {
    setup: () => {
      editor = useEditorStore()
    },
  })
  mounted.push(result.wrapper)
  if (editor === undefined) throw new Error('no store')
  const answer = vi.spyOn(editor, 'answerScope')
  editor.scopeQuestion = question
  await flushPromises()
  return { editor, answer }
}

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)
const text = (selector: string) => $(selector)?.textContent?.replace(/\s+/g, ' ').trim()

describe('the scope change question', () => {
  it('names the file and where its edits are, and answers with each choice', async () => {
    const { answer } = await mountDialog({ label: 'E01', from: 'job', to: 'group', canKeep: true })
    expect(text('.p-dialog-title')).toBe('Your changes to E01')
    expect(text('[data-field="situation"]')).toBe(
      'You changed E01 while it was open on its own. The group does not have these changes. Where do they go?',
    )
    expect(text('[data-choice="file"]')).toBe('Keep for E01 only')
    expect($('[data-field="keep-not"]')).toBeNull()
    for (const [choice, value] of [
      ['group', 'group'],
      ['file', 'file'],
      ['discard', 'discard'],
      ['cancel', null],
    ] as const) {
      $(`[data-choice="${choice}"]`)?.click()
      expect(answer).toHaveBeenLastCalledWith(value)
    }
  })

  it('says where the edits went in a group scope', async () => {
    await mountDialog({ label: 'E03', from: 'file', to: 'group', canKeep: true })
    expect(text('[data-field="situation"]')).toBe(
      'Your changes went to E03 only. Where do they go?',
    )
  })

  it('cannot keep the edits for one file when a track was added or removed', async () => {
    const { answer } = await mountDialog({
      label: 'E01',
      from: 'group',
      to: 'file',
      canKeep: false,
    })
    expect(($('[data-choice="file"]') as HTMLButtonElement).disabled).toBe(true)
    expect(text('[data-field="keep-not"]')).toBe(
      'E01 cannot keep them alone: a track was added or removed.',
    )
    $('[data-choice="file"]')?.click()
    expect(answer).not.toHaveBeenCalled()
  })

  it('Escape cancels', async () => {
    const { answer } = await mountDialog({ label: 'E01', from: 'job', to: 'group', canKeep: true })
    $('.p-dialog')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape' }))
    await flushPromises()
    expect(answer).toHaveBeenCalledWith(null)
  })
})
