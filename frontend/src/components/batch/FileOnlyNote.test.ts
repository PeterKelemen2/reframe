import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import type { Schemas, SourceEntry } from '@/api/types'
import { mountShell } from '@/components/shell/testing'
import { sampleJob, samplePreset } from '@/editor/testing/samples'
import { type GroupScope, useEditorStore } from '@/stores/editor'
import { templateOfPreset } from '@/stores/presets'
import { useSourcesStore } from '@/stores/sources'

import { useFileOnly } from './fileOnly'
import FileOnlyNote from './FileOnlyNote.vue'

const episodes: SourceEntry[] = [1, 2, 5].map((n) => ({
  id: `e0${n}`,
  path: `/m/show/Show.S01E0${n}.mkv`,
  source: null,
}))

const grouping: Schemas['BatchGrouping'] = {
  groups: [
    {
      id: 'g1',
      name: 'Show S01',
      level: 'standard',
      representative: '/m/show/Show.S01E01.mkv',
      fingerprint: {} as Schemas['Fingerprint'],
      members: episodes.map((episode, index) => ({
        path: episode.path,
        season: 1,
        episode: [1, 2, 5][index],
        match: 'exact',
      })),
    },
  ],
  issues: [],
}

const TEMPLATE = templateOfPreset(samplePreset())

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

function editGroup(editor: ReturnType<typeof useEditorStore>, scope: GroupScope, shown = 'e05') {
  editor.target = {
    kind: 'group',
    groupId: 'g1',
    sourceId: shown,
    job: sampleJob(),
    template: TEMPLATE,
    presetId: null,
    overrides: {},
    scope,
  }
}

async function mountNote(scope: GroupScope | null) {
  let editor: ReturnType<typeof useEditorStore> | undefined
  const result = await mountShell(FileOnlyNote, {
    setup: () => {
      const sources = useSourcesStore()
      editor = useEditorStore()
      sources.entries = episodes
      sources.grouping = grouping
      sources.activeId = 'e05'
      if (scope === null) editor.target = { kind: 'job', sourceId: 'e05', job: sampleJob() }
      else editGroup(editor, scope)
    },
  })
  mounted.push(result.wrapper)
  if (editor === undefined) throw new Error('no editor')
  return { editor, fileOnly: useFileOnly() }
}

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)
const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim()
const announced = () => text($('[data-field="scope-announcement"]'))

describe('one-file editing', () => {
  it('is on only while the edited group sends its edits to the shown file', async () => {
    const { editor, fileOnly } = await mountNote('group')
    expect(fileOnly.value).toBeNull()
    editGroup(editor, 'file')
    expect(fileOnly.value).toEqual({ label: 'E05', others: 2 })
    editor.target = { kind: 'job', sourceId: 'e05', job: sampleJob() }
    expect(fileOnly.value).toBeNull()
  })

  it('says which file the edits change, under the tabs', async () => {
    await mountNote('file')
    expect(text($('[data-state="file-only"]'))).toBe(
      "Editing E05 only. The other 2 files keep the group's settings.",
    )
  })

  it('shows nothing while the edits go to the whole group, or outside a group', async () => {
    await mountNote('group')
    expect($('[data-state="file-only"]')).toBeNull()
    document.body.replaceChildren()
    await mountNote(null)
    expect($('[data-state="file-only"]')).toBeNull()
  })

  it('announces a change of where the edits go, and nothing when a group opens', async () => {
    const { editor } = await mountNote(null)
    expect($('[data-field="scope-announcement"]')?.getAttribute('role')).toBe('status')
    editGroup(editor, 'group')
    await flushPromises()
    expect(announced()).toBe('')
    editGroup(editor, 'file')
    await flushPromises()
    expect(announced()).toBe('Edits now change E05 only.')
    editGroup(editor, 'file', 'e02')
    await flushPromises()
    expect(announced()).toBe('Edits now change E02 only.')
    editGroup(editor, 'group', 'e02')
    await flushPromises()
    expect(announced()).toBe('Edits now change every file of the group.')
  })
})
