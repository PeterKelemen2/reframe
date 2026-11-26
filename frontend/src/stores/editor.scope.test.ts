import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { configureClient } from '@/api/client'
import { FakeServer, type Recorded } from '@/api/testing/fakes'
import type { BatchGroup, JobSettings, JobTemplate, JsonPatchOp, Resolution } from '@/api/types'
import { applyOps } from '@/editor/patch'
import { sampleJob, samplePreset } from '@/editor/testing/samples'

import { EDIT_DEBOUNCE, useEditorStore } from './editor'
import { templateOfPreset } from './presets'
import { useSourcesStore } from './sources'

const PRESET = 'h265-mkv-1080p'
const IDS = ['e1', 'e2', 'e3']
const X265 = templateOfPreset(samplePreset()).video?.encoder

function pathOf(id: string): string {
  return `/media/${id}.mkv`
}

function group(): BatchGroup {
  return {
    id: 'g1',
    name: 'Show S01',
    level: 'standard',
    representative: pathOf('e1'),
    fingerprint: { level: 'standard', tracks: [], digest: 'd' },
    members: IDS.map((member, index) => ({
      path: pathOf(member),
      match: 'exact',
      episode: index + 1,
    })),
  }
}

/** The job takes the template's video and output options, then the override's `/job` part. */
function row(template: JobTemplate, id: string, override: JsonPatchOp[] = []): Resolution {
  let job = sampleJob()
  job.source.path = pathOf(id)
  job.preset_id = null
  job.output = { ...job.output!, ...template.output, path: `/out/${id}.mkv` }
  job.video = { ...template.video!, metadata: job.video!.metadata }
  const own: JsonPatchOp[] = []
  for (const op of override) {
    if (op.path.startsWith('/job/')) own.push({ ...op, path: op.path.slice(4) })
  }
  job = applyOps(job, own)
  return { path: pathOf(id), job, matches: [], issues: [], status: 'ok', override }
}

type ResolveBody = {
  template: JobTemplate
  source_ids: string[]
  overrides: Record<string, JsonPatchOp[]>
}

function body<T>(request: Recorded | undefined): T {
  return request?.body as T
}

async function flush(): Promise<void> {
  await vi.advanceTimersByTimeAsync(5)
}

type Editor = ReturnType<typeof useEditorStore>

function groupOf(editor: Editor) {
  const current = editor.target
  if (current?.kind !== 'group') throw new Error('no group')
  return current
}

/** A scope change that asks: the question, then the change once answered. */
async function asked(change: Promise<unknown>) {
  await flush()
  const editor = useEditorStore()
  expect(editor.scopeQuestion).not.toBeNull()
  return {
    question: editor.scopeQuestion,
    async answer(choice: Parameters<Editor['answerScope']>[0]) {
      editor.answerScope(choice)
      await flush()
      return change
    },
  }
}

/** E02 open as one job, with the encoder changed. */
async function changedMember(): Promise<Editor> {
  const editor = useEditorStore()
  await editor.open('e2')
  editor.set('/video/encoder', 'libx264')
  expect(editor.jobChanged).toBe(true)
  return editor
}

async function grouped(): Promise<Editor> {
  const editor = useEditorStore()
  await editor.editGroup('g1')
  await flush()
  return editor
}

/** The group in scope `group`, with the encoder changed in its template. */
async function changedGroup(): Promise<Editor> {
  const editor = await grouped()
  editor.set('/video/encoder', 'libx264')
  await vi.advanceTimersByTimeAsync(EDIT_DEBOUNCE)
  await flush()
  expect(groupOf(editor).template.video?.encoder).toBe('libx264')
  return editor
}

describe('the editor store, scope changes', () => {
  let server: FakeServer

  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    server = new FakeServer()
      .on('POST /api/jobs/draft', (request) => {
        const { source_id } = body<{ source_id: string }>(request)
        const job = { ...(row(templateOfPreset(samplePreset()), source_id).job as JobSettings) }
        job.preset_id = PRESET
        return { job, decisions: [], subtitle_decisions: [], naming: null, issues: [], notes: [] }
      })
      .on('POST /api/presets/diff', [])
      .on('GET /api/presets', { presets: [samplePreset()], default_id: PRESET })
      .on(`GET /api/presets/${PRESET}`, samplePreset())
      .on('POST /api/batch/resolve', (request) => {
        const { template, source_ids, overrides } = body<ResolveBody>(request)
        const rows = source_ids.map((id) => row(template, id, overrides[id]))
        return { columns: [], rows, issues: [] }
      })
      .on('POST /api/batch/resolve-run', (request) => {
        const { template, source_ids, overrides } = body<ResolveBody>(request)
        const rows = source_ids.map((id) => row(template, id, overrides[id]))
        return { grouping: { groups: [], issues: [] }, resolutions: [{ columns: [], rows }] }
      })
      .on('POST /api/batch/derive', (request) => {
        const sent = body<{ job: JobSettings; sections: string[]; base: JobTemplate }>(request)
        return sent.sections.includes('video')
          ? { ...sent.base, video: { ...sent.job.video!, metadata: sent.base.video?.metadata } }
          : sent.base
      })
    configureClient({ baseUrl: 'http://server', token: 't', fetch: server.fetch })
    const sources = useSourcesStore()
    sources.entries = [...IDS, 'other'].map((id) => ({ id, path: pathOf(id), source: null }))
    sources.grouping = { groups: [group()], issues: [] }
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function requests(route: string): Recorded[] {
    return server.requests.filter((request) => `${request.method} ${request.path}` === route)
  }

  describe('Edit group from a member open as one job', () => {
    it('asks where its edits go, naming the file', async () => {
      const editor = await changedMember()
      const { question, answer } = await asked(editor.editGroup('g1'))
      expect(question).toEqual({ label: 'E02', from: 'job', to: 'group', canKeep: true })
      expect(editor.target?.kind).toBe('job')
      expect(await answer('group')).toBe(true)
    })

    it('Apply to the group: derived into the template, and that file shown', async () => {
      const editor = await changedMember()
      await (await asked(editor.editGroup('g1'))).answer('group')
      const target = groupOf(editor)
      expect(target).toMatchObject({ sourceId: 'e2', scope: 'group', overrides: {} })
      expect(target.template.video?.encoder).toBe('libx264')
      expect(editor.job?.video?.encoder).toBe('libx264')
      expect(body(requests('POST /api/batch/derive')[0])).toMatchObject({
        source_id: 'e2',
        sections: ['video'],
      })
      expect(useSourcesStore().activeId).toBe('e2')
    })

    it('Keep for E02 only: the edits become its override; the template stays', async () => {
      const editor = await changedMember()
      await (await asked(editor.editGroup('g1'))).answer('file')
      const target = groupOf(editor)
      expect(target.template.video?.encoder).toBe(X265)
      expect(target.overrides).toEqual({
        e2: [{ op: 'replace', path: '/job/video/encoder', value: 'libx264' }],
      })
      expect(requests('POST /api/batch/derive')).toHaveLength(0)
    })

    it('Discard: the group as it was; an undo brings the job back with its edits', async () => {
      const editor = await changedMember()
      const job = editor.job
      await (await asked(editor.editGroup('g1'))).answer('discard')
      expect(groupOf(editor).template.video?.encoder).toBe(X265)
      expect(groupOf(editor).overrides).toEqual({})

      editor.undo()
      expect(editor.target).toMatchObject({ kind: 'job', sourceId: 'e2' })
      expect(editor.job).toBe(job)
      expect(editor.jobChanged).toBe(true)
      expect(useSourcesStore().activeId).toBe('e2')
    })

    it('Cancel: nothing changes', async () => {
      const editor = await changedMember()
      const target = editor.target
      expect(await (await asked(editor.editGroup('g1'))).answer(null)).toBe(false)
      expect(editor.target).toBe(target)
      expect(requests('POST /api/batch/derive')).toHaveLength(0)
    })

    it('cannot keep a removed track for one file', async () => {
      const editor = useEditorStore()
      await editor.open('e2')
      editor.patch([{ op: 'remove', path: '/audio/1' }])
      const { question, answer } = await asked(editor.editGroup('g1'))
      expect(question?.canKeep).toBe(false)
      await answer(null)
    })

    it('a crop the server detected is no edit of the job', async () => {
      const editor = useEditorStore()
      await editor.open('e2')
      editor.amend([{ op: 'replace', path: '/dimensions/crop/mode', value: 'manual' }])
      expect(editor.jobChanged).toBe(false)
      expect(await editor.editGroup('g1')).toBe(true)
      expect(editor.scopeQuestion).toBeNull()
    })

    it('asks nothing without edits, and is still one undo step', async () => {
      const editor = useEditorStore()
      await editor.open('e2')
      expect(await editor.editGroup('g1')).toBe(true)
      expect(editor.scopeQuestion).toBeNull()
      expect(editor.canUndo).toBe(true)
      expect(editor.jobChanged).toBe(false)
    })
  })

  describe('a change of where edits go', () => {
    it('Group to This file only asks about the template’s edits; Keep moves them into the override', async () => {
      const editor = await changedGroup()
      const { question, answer } = await asked(editor.setScope('file'))
      expect(question).toEqual({ label: 'E01', from: 'group', to: 'file', canKeep: true })
      await answer('file')
      const target = groupOf(editor)
      expect(target.scope).toBe('file')
      expect(target.template.video?.encoder).toBe(X265)
      expect(target.overrides.e1).toEqual([
        { op: 'replace', path: '/job/video/encoder', value: 'libx264' },
      ])
      expect(editor.job?.video?.encoder).toBe('libx264')
    })

    it('Group to This file only: Apply keeps the template, Discard takes it back', async () => {
      const editor = await changedGroup()
      await (await asked(editor.setScope('file'))).answer('group')
      expect(groupOf(editor)).toMatchObject({ scope: 'file', overrides: {} })
      expect(groupOf(editor).template.video?.encoder).toBe('libx264')

      editor.undo()
      expect(groupOf(editor).scope).toBe('group')
      await (await asked(editor.setScope('file'))).answer('discard')
      expect(groupOf(editor).template.video?.encoder).toBe(X265)
      expect(editor.job?.video?.encoder).toBe(X265)
    })

    it('This file only to Group: Apply puts the override into the template and out of the file', async () => {
      const editor = await grouped()
      await editor.setScope('file')
      await flush()
      editor.set('/video/encoder', 'libx264')
      const { question, answer } = await asked(editor.setScope('group'))
      expect(question).toMatchObject({ from: 'file', to: 'group' })
      await answer('group')
      const target = groupOf(editor)
      expect(target.scope).toBe('group')
      expect(target.template.video?.encoder).toBe('libx264')
      expect(target.overrides).toEqual({})
    })

    it('This file only to Group: Keep leaves the override; Discard drops it', async () => {
      const editor = await grouped()
      await editor.setScope('file')
      await flush()
      editor.set('/video/encoder', 'libx264')
      await (await asked(editor.setScope('group'))).answer('file')
      expect(groupOf(editor).overrides.e1).toHaveLength(1)
      expect(groupOf(editor).template.video?.encoder).toBe(X265)

      editor.undo()
      expect(groupOf(editor).scope).toBe('file')
      await (await asked(editor.setScope('group'))).answer('discard')
      expect(groupOf(editor).overrides).toEqual({})
    })

    it('asks nothing once the edits have a place: the scope’s edits start again', async () => {
      const editor = await changedGroup()
      await (await asked(editor.setScope('file'))).answer('group')
      await editor.setScope('group')
      expect(editor.scopeQuestion).toBeNull()
      expect(groupOf(editor).scope).toBe('group')
    })

    it('an undo restores the scope and the document; a redo the answer', async () => {
      const editor = await changedGroup()
      await (await asked(editor.setScope('file'))).answer('file')
      editor.undo()
      expect(groupOf(editor).scope).toBe('group')
      expect(groupOf(editor).template.video?.encoder).toBe('libx264')
      expect(groupOf(editor).overrides).toEqual({})
      // Past the scope change: the template edit itself.
      editor.undo()
      expect(groupOf(editor).template.video?.encoder).toBe(X265)
      editor.redo()
      editor.redo()
      expect(groupOf(editor).scope).toBe('file')
      expect(groupOf(editor).template.video?.encoder).toBe(X265)
      expect(groupOf(editor).overrides.e1).toHaveLength(1)
      expect(editor.canRedo).toBe(false)
    })
  })

  describe('Close group', () => {
    it('shows the file as the group gives it, with the group’s preset; one undo step', async () => {
      const editor = await grouped()
      await editor.setScope('file')
      await flush()
      editor.set('/video/encoder', 'libx264')
      await (await asked(editor.closeGroup())).answer('file')
      expect(editor.target).toMatchObject({ kind: 'job', sourceId: 'e1' })
      expect(editor.job?.video?.encoder).toBe('libx264')
      expect(editor.job?.preset_id).toBe(PRESET)
      expect(editor.jobChanged).toBe(false)

      editor.undo()
      expect(groupOf(editor)).toMatchObject({ scope: 'file', sourceId: 'e1' })
      editor.redo()
      expect(editor.target?.kind).toBe('job')
    })

    it('Discard takes the template’s edits back before the file opens alone', async () => {
      const editor = await changedGroup()
      const { question, answer } = await asked(editor.closeGroup())
      expect(question).toMatchObject({ from: 'group', to: 'job' })
      await answer('discard')
      expect(editor.job?.video?.encoder).toBe(X265)
      editor.undo()
      expect(groupOf(editor).template.video?.encoder).toBe('libx264')
    })
  })

  it('resolveGroup resolves a group that is not edited and leaves the editor as it is', async () => {
    const editor = await changedMember()
    const target = editor.target
    const resolution = await editor.resolveGroup('g1')
    expect(resolution.rows?.map((found) => found.path)).toEqual(IDS.map(pathOf))
    expect(body<ResolveBody>(requests('POST /api/batch/resolve-run')[0])).toMatchObject({
      source_ids: IDS,
      overrides: {},
    })
    expect(editor.target).toBe(target)
    expect(editor.scopeQuestion).toBeNull()
  })
})
