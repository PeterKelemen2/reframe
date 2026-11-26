import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError, configureClient } from '@/api/client'
import { deferred, FakeServer, problem, type Recorded } from '@/api/testing/fakes'
import type { JobSettings, MediaSource, Schemas, SourceEntry, TaskInfo } from '@/api/types'
import { sampleDraft, sampleJob, samplePreset } from '@/editor/testing/samples'
import { platform } from '@/platform'

import { useEditorStore } from './editor'
import { GROUP_LEVEL, SourceOpenError, useSourcesStore } from './sources'
import { TaskLostError, useTasksStore } from './tasks'
import { useToastStore } from './toasts'

function source(path: string, warnings: string[] = []): MediaSource {
  return {
    schema_version: 1,
    ref: { path },
    container: { display_name: 'MKV', duration: 4 },
    video: [],
    warnings,
  }
}

const idOf = (path: string) => `src-${path.split('/').at(-1)}`

// Unique across the tests: a timer of an earlier test must not end a task of a later one.
let tasksStarted = 0

interface Probe {
  request: Recorded
  taskId: string
}

/**
 * A server with media files and folders. `POST /api/sources` starts a task the test ends with
 * `done`, `fail` or `lose`; `auto` ends each one at once with what the files give.
 */
class MediaServer extends FakeServer {
  files = new Map<string, MediaSource | null>()
  folders = new Map<string, string[]>()
  /** `GET /api/sources`: what this server probed (other clients' sources too). */
  registry: SourceEntry[] = []
  probes: Probe[] = []
  auto = true
  groupings: Schemas['BatchGrouping'][] = []

  constructor() {
    super()
    this.on('POST /api/sources', (request) => {
      const probe = { request, taskId: `t${++tasksStarted}` }
      this.probes.push(probe)
      if (this.auto) setTimeout(() => this.done(probe), 0)
      return { task_id: probe.taskId }
    })
      .on('GET /api/sources', () => this.registry)
      .on('POST /api/batch/group', () => this.groupings.shift() ?? { groups: [], issues: [] })
  }

  add(path: string, media: MediaSource | null = source(path)): this {
    this.files.set(path, media)
    this.on(`DELETE /api/sources/${idOf(path)}`, () => new Response(null, { status: 204 }))
    return this
  }

  /** The task's result: each file of the paths that has a source, the others as errors. */
  summary(paths: string[]) {
    const files = paths.flatMap((path) => this.folders.get(path) ?? [path])
    const sources = files
      .filter((file) => this.files.get(file))
      .map((file) => ({ id: idOf(file), path: file }))
    const errors = files
      .filter((file) => !this.files.get(file))
      .map((file) => ({ path: file, code: 'probe.not_found', message: 'The file does not exist.' }))
    for (const { id, path } of sources) {
      this.registry = this.registry.filter((entry) => entry.id !== id)
      this.registry.push({ id, path, source: this.files.get(path) ?? null })
    }
    return { sources, errors }
  }

  done(probe: Probe, result?: unknown): void {
    const { paths } = probe.request.body as { paths: string[] }
    useTasksStore().onTaskDone({
      type: 'task.done',
      task: {
        id: probe.taskId,
        kind: 'probe_sources',
        state: 'done',
        result: (result ?? this.summary(paths)) as never,
      },
    })
  }

  progress(probe: Probe, task: Partial<TaskInfo>): void {
    useTasksStore().onTaskProgress({
      type: 'task.progress',
      task: { id: probe.taskId, kind: 'probe_sources', state: 'running', ...task },
    })
  }

  end(probe: Probe, task: Partial<TaskInfo>): void {
    useTasksStore().onTaskDone({
      type: 'task.done',
      task: { id: probe.taskId, kind: 'probe_sources', state: 'failed', ...task },
    })
  }

  last(): Probe {
    const probe = this.probes.at(-1)
    if (probe === undefined) throw new Error('no probe yet')
    return probe
  }
}

function group(
  name: string,
  members: { path: string; match?: 'exact' | 'near'; differences?: string[] }[],
): Schemas['BatchGroup'] {
  return {
    id: `g:${name}`,
    name,
    level: 'standard',
    representative: members[0]?.path ?? '',
    fingerprint: {} as Schemas['Fingerprint'],
    members: members.map((member) => ({ match: 'exact', differences: [], ...member })),
  }
}

describe('the sources store', () => {
  let server: MediaServer
  let editorOpen: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    setActivePinia(createPinia())
    server = new MediaServer()
      .add('/media/a.mkv')
      .add('/media/b.mkv', source('/media/b.mkv', ['The container reports no duration.']))
      .add('/media/c.mkv')
    configureClient({ baseUrl: 'http://server', token: 't', fetch: server.fetch })
    const editor = useEditorStore()
    editorOpen = vi.spyOn(editor, 'open').mockResolvedValue()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** `a.mkv` (active) and `b.mkv` open; the requests and calls so far forgotten. */
  async function openTwo() {
    const sources = useSourcesStore()
    await sources.open(['/media/a.mkv', '/media/b.mkv'])
    editorOpen.mockClear()
    server.requests.length = 0
    return sources
  }

  /** Waits until the store shows the run of the `count`th probe task. */
  async function running(count: number): Promise<void> {
    await vi.waitFor(() => {
      expect(server.probes).toHaveLength(count)
      expect(useSourcesStore().probing.map((run) => run.taskId)).toEqual([server.last().taskId])
    })
  }

  function deletes(): string[] {
    return server.requests
      .filter((request) => request.method === 'DELETE')
      .map((request) => request.path.replace('/api/sources/', ''))
  }

  describe('open', () => {
    it('probes the paths and adds their sources with their warnings, not other clients’ ones', async () => {
      server.registry = [
        { id: 'other', path: '/media/other.mkv', source: source('/media/other.mkv') },
      ]
      const sources = useSourcesStore()
      const found = await sources.open(['/media/a.mkv', '/media/b.mkv'])
      expect(server.last().request.body).toEqual({
        paths: ['/media/a.mkv', '/media/b.mkv'],
        recursive: false,
      })
      expect(found.map((entry) => entry.id)).toEqual([idOf('/media/a.mkv'), idOf('/media/b.mkv')])
      expect(sources.entries.map((entry) => entry.path)).toEqual(['/media/a.mkv', '/media/b.mkv'])
      expect(sources.entries[1]?.source?.warnings).toEqual(['The container reports no duration.'])
    })

    it('asks for the subfolders when recursive', async () => {
      server.folders.set('/media/show', ['/media/a.mkv'])
      await useSourcesStore().open(['/media/show'], { recursive: true })
      expect(server.last().request.body).toEqual({ paths: ['/media/show'], recursive: true })
    })

    it('shows the task’s progress as 0 to 1 while it runs, then drops the run', async () => {
      server.auto = false
      const sources = useSourcesStore()
      const opening = sources.open(['/media/a.mkv'])
      await running(1)
      expect(sources.probing).toEqual([
        { taskId: server.last().taskId, paths: ['/media/a.mkv'], progress: null, message: null },
      ])
      server.progress(server.last(), { progress: 50, message: '1/2 files' })
      await vi.waitFor(() =>
        expect(sources.probing[0]).toMatchObject({ progress: 0.5, message: '1/2 files' }),
      )
      server.done(server.last())
      await opening
      expect(sources.probing).toEqual([])
    })

    it('selects the first new source when none is active, with the editor’s preset', async () => {
      const sources = useSourcesStore()
      const editor = useEditorStore()
      vi.spyOn(editor, 'presetId', 'get').mockReturnValue('h264')
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      expect(sources.activeId).toBe(idOf('/media/a.mkv'))
      expect(editorOpen).toHaveBeenCalledExactlyOnceWith(idOf('/media/a.mkv'), 'h264')
    })

    it('edits the group that an opened folder makes (a season) instead of its first file', async () => {
      const files = ['/media/show/e1.mkv', '/media/show/e2.mkv', '/media/show/extra.mkv']
      for (const file of files) server.add(file)
      server.folders.set('/media/show/', files)
      const season = group('Show S01', [{ path: files[0] ?? '' }, { path: files[1] ?? '' }])
      server.groupings.push({ groups: [season], issues: [] })
      const editGroup = vi.spyOn(useEditorStore(), 'editGroup').mockResolvedValue(true)
      await useSourcesStore().open(['/media/show/'])
      expect(editGroup).toHaveBeenCalledExactlyOnceWith(season.id)
      expect(editorOpen).not.toHaveBeenCalled()
    })

    it('opens the first file of files opened one by one, even when they make a group', async () => {
      const season = group('Show S01', [{ path: '/media/a.mkv' }, { path: '/media/b.mkv' }])
      server.groupings.push({ groups: [season], issues: [] })
      const editGroup = vi.spyOn(useEditorStore(), 'editGroup').mockResolvedValue(true)
      await useSourcesStore().open(['/media/a.mkv', '/media/b.mkv'])
      expect(editGroup).not.toHaveBeenCalled()
      expect(editorOpen).toHaveBeenCalledOnce()
    })

    it('makes the first newly opened source the active one', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv'])
      await sources.open(['/media/b.mkv', '/media/c.mkv'])
      expect(sources.activeId).toBe(idOf('/media/b.mkv'))
      expect(editorOpen).toHaveBeenCalledTimes(2)
      expect(editorOpen.mock.lastCall?.[0]).toBe(idOf('/media/b.mkv'))
    })

    it('leaves the selection with select: false', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv'], { select: false })
      expect(sources.activeId).toBeNull()
      expect(editorOpen).not.toHaveBeenCalled()
    })

    it('puts a source opened again in its place instead of adding it twice', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      server.files.set('/media/a.mkv', source('/media/a.mkv', ['changed']))
      await sources.open(['/media/a.mkv'])
      expect(sources.entries.map((entry) => entry.path)).toEqual(['/media/a.mkv', '/media/b.mkv'])
      expect(sources.entries[0]?.source?.warnings).toEqual(['changed'])
    })

    it('lists the paths that gave no source in one warning toast', async () => {
      const sources = useSourcesStore()
      const found = await sources.open(['/media/a.mkv', '/media/gone.mkv'])
      expect(found.map((entry) => entry.path)).toEqual(['/media/a.mkv'])
      expect(useToastStore().items).toEqual([
        expect.objectContaining({
          severity: 'warn',
          summary: 'Some paths could not be opened',
          detail: 'gone.mkv: The file does not exist.',
        }),
      ])
    })

    it('joins a failure’s message and its detail as one sentence after another', async () => {
      server.auto = false
      const sources = useSourcesStore()
      const opening = sources.open(['/media/bad.mkv', '/etc/x.mkv'])
      await running(1)
      server.done(server.last(), {
        sources: [],
        errors: [
          {
            path: '/media/bad.mkv',
            code: 'probe.failed',
            message: 'ffprobe could not read the file (exit code 1).',
            detail: '/media/bad.mkv: Invalid data found when processing input',
          },
          {
            path: '/etc/x.mkv',
            code: 'path.outside_roots',
            message: 'The path is outside the allowed folders',
            detail: '/etc/x.mkv is not inside a folder that this server may read.',
          },
        ],
      })
      await opening
      expect(useToastStore().items.map((item) => item.detail)).toEqual([
        'bad.mkv: ffprobe could not read the file (exit code 1). /media/bad.mkv: Invalid data found when processing input\n' +
          'x.mkv: The path is outside the allowed folders: /etc/x.mkv is not inside a folder that this server may read.',
      ])
    })

    it('shows a failed probe task as an error toast and adds nothing', async () => {
      server.auto = false
      const sources = useSourcesStore()
      const opening = sources.open(['/media/a.mkv'])
      await running(1)
      server.end(server.last(), { state: 'failed', error: 'ffprobe crashed' })
      expect(await opening).toEqual([])
      expect(sources.entries).toEqual([])
      expect(useToastStore().items).toEqual([
        expect.objectContaining({ severity: 'error', detail: 'ffprobe crashed' }),
      ])
    })

    it('adds nothing and says nothing for a cancelled probe task', async () => {
      server.auto = false
      const sources = useSourcesStore()
      const opening = sources.open(['/media/a.mkv'])
      await running(1)
      server.end(server.last(), { state: 'cancelled' })
      expect(await opening).toEqual([])
      expect(useToastStore().items).toEqual([])
    })

    it('probes again once when the server forgot the task (it restarted)', async () => {
      server.auto = false
      const tasks = useTasksStore()
      const wait = vi.spyOn(tasks, 'wait').mockRejectedValueOnce(new TaskLostError('t1'))
      const sources = useSourcesStore()
      const opening = sources.open(['/media/a.mkv'])
      await running(2)
      expect(server.probes).toHaveLength(2)
      expect(sources.probing.map((run) => run.taskId)).toEqual([server.last().taskId])
      server.done(server.last())
      expect((await opening).map((entry) => entry.path)).toEqual(['/media/a.mkv'])
      expect(wait).toHaveBeenCalledTimes(2)
    })

    it('rejects when the server forgets the task a second time', async () => {
      vi.spyOn(useTasksStore(), 'wait').mockRejectedValue(new TaskLostError('t'))
      const sources = useSourcesStore()
      await expect(sources.open(['/media/a.mkv'])).rejects.toBeInstanceOf(TaskLostError)
      expect(server.probes).toHaveLength(2)
      expect(sources.probing).toEqual([])
    })

    it('rejects with the server’s problem for a path outside the roots, and starts nothing', async () => {
      server.on('POST /api/sources', () =>
        problem(403, 'path.outside_roots', 'The path is outside the allowed folders'),
      )
      const sources = useSourcesStore()
      await expect(sources.open(['/etc/passwd'])).rejects.toBeInstanceOf(ApiError)
      expect(sources.probing).toEqual([])
      expect(sources.entries).toEqual([])
    })

    it('sends nothing for no paths', async () => {
      expect(await useSourcesStore().open([])).toEqual([])
      expect(server.requests).toEqual([])
    })
  })

  describe('grouping', () => {
    it('groups the open sources at the standard level', async () => {
      const grouping = {
        groups: [group('Show S01', [{ path: '/media/a.mkv' }, { path: '/media/b.mkv' }])],
        issues: [],
      }
      server.groupings.push(grouping)
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      const request = server.requests.find((r) => r.path === '/api/batch/group')
      expect(request?.body).toEqual({
        source_ids: [idOf('/media/a.mkv'), idOf('/media/b.mkv')],
        level: GROUP_LEVEL,
      })
      expect(GROUP_LEVEL).toBe('standard')
      expect(sources.grouping).toEqual(grouping)
    })

    it('leaves out a source whose file changed or is gone, and needs two sources', async () => {
      server.add('/media/stale.mkv')
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/stale.mkv'])
      expect(server.count('POST /api/batch/group')).toBe(1)
      sources.entries = sources.entries.map((entry) =>
        entry.path === '/media/stale.mkv' ? { ...entry, source: null } : entry,
      )
      await sources.open(['/media/b.mkv'])
      const last = server.requests.findLast((r) => r.path === '/api/batch/group')
      expect((last?.body as { source_ids: string[] } | undefined)?.source_ids).toEqual([
        idOf('/media/a.mkv'),
        idOf('/media/b.mkv'),
      ])
      await sources.remove(idOf('/media/b.mkv'))
      expect(sources.grouping).toBeNull()
      expect(server.count('POST /api/batch/group')).toBe(2)
    })

    it('keeps the newest grouping when an older answer comes last', async () => {
      const older = deferred<Schemas['BatchGrouping']>()
      const newer = {
        groups: [group('newer', [{ path: '/media/a.mkv' }, { path: '/media/c.mkv' }])],
        issues: [],
      }
      let calls = 0
      server.on('POST /api/batch/group', () => (++calls === 1 ? older.promise : newer))
      const sources = useSourcesStore()
      const first = sources.open(['/media/a.mkv', '/media/b.mkv'])
      await vi.waitFor(() => expect(calls).toBe(1))
      await sources.open(['/media/c.mkv'])
      older.resolve({ groups: [group('older', [])], issues: [] })
      await first
      expect(sources.grouping).toEqual(newer)
    })

    it('has no grouping when the server cannot group, and says nothing', async () => {
      server.on('POST /api/batch/group', () => problem(409, 'source.stale', 'Stale'))
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      expect(sources.grouping).toBeNull()
      expect(useToastStore().items).toEqual([])
    })
  })

  describe('select', () => {
    it('opens the source in the editor with the editor’s preset', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      vi.spyOn(useEditorStore(), 'presetId', 'get').mockReturnValue('h264')
      await sources.select(idOf('/media/b.mkv'))
      expect(sources.activeId).toBe(idOf('/media/b.mkv'))
      expect(editorOpen).toHaveBeenLastCalledWith(idOf('/media/b.mkv'), 'h264')
    })

    it('does not draft the source the editor has open again (its edits stay)', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv'])
      const editor = useEditorStore()
      editor.target = { kind: 'job', sourceId: idOf('/media/a.mkv'), job: {} as never }
      await sources.select(idOf('/media/a.mkv'))
      expect(editorOpen).toHaveBeenCalledOnce()
    })

    it('when the draft fails, the editor’s source is active again and the error goes on', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      const editor = useEditorStore()
      editor.target = { kind: 'job', sourceId: idOf('/media/a.mkv'), job: {} as never }
      const refused = new ApiError(409, {
        type: 'about:blank',
        title: 'Stale',
        status: 409,
        code: 'source.stale',
      })
      editorOpen.mockRejectedValueOnce(refused)
      await expect(sources.select(idOf('/media/b.mkv'))).rejects.toBe(refused)
      expect(sources.activeId).toBe(idOf('/media/a.mkv'))
    })

    it('ignores an id that is not open', async () => {
      const sources = useSourcesStore()
      await sources.select('nope')
      expect(sources.activeId).toBeNull()
      expect(editorOpen).not.toHaveBeenCalled()
    })
  })

  describe('remove', () => {
    it('forgets the source on the server and here; the editor closes with its source', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      const editor = useEditorStore()
      editor.target = { kind: 'job', sourceId: idOf('/media/a.mkv'), job: {} as never }
      const close = vi.spyOn(editor, 'close')
      await sources.remove(idOf('/media/a.mkv'))
      expect(deletes()).toEqual([idOf('/media/a.mkv')])
      expect(sources.entries.map((entry) => entry.path)).toEqual(['/media/b.mkv'])
      expect(sources.activeId).toBeNull()
      expect(close).toHaveBeenCalledOnce()
    })

    it('closes the editor when the source it is drafting goes', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      const editor = useEditorStore()
      editor.target = { kind: 'job', sourceId: idOf('/media/a.mkv'), job: {} as never }
      editorOpen.mockReturnValueOnce(new Promise(() => {}))
      void sources.select(idOf('/media/b.mkv'))
      const close = vi.spyOn(editor, 'close')
      await sources.remove(idOf('/media/b.mkv'))
      expect(close).toHaveBeenCalledOnce()
      expect(sources.activeId).toBeNull()
    })

    it('keeps the draft of the source being selected when the editor’s source goes meanwhile', async () => {
      editorOpen.mockRestore()
      const held = deferred()
      let hold = false
      server
        .on('POST /api/jobs/draft', async (request) => {
          const { source_id } = request.body as { source_id: string }
          if (hold) await held.promise
          return sampleDraft({ ...sampleJob(), source: { path: source_id } } as JobSettings)
        })
        .on('POST /api/presets/diff', [])
        .on('GET /api/presets/h265-mkv-1080p', samplePreset())
      const sources = useSourcesStore()
      const editor = useEditorStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      expect(editor.job?.source.path).toBe(idOf('/media/a.mkv'))

      hold = true
      const selecting = sources.select(idOf('/media/b.mkv'))
      await sources.remove(idOf('/media/a.mkv'))
      expect(editor.job).toBeNull()
      held.resolve()
      await selecting

      expect(sources.activeId).toBe(idOf('/media/b.mkv'))
      expect(editor.job?.source.path).toBe(idOf('/media/b.mkv'))
    })

    it('keeps the active source and the editor when another one goes', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      const editor = useEditorStore()
      editor.target = { kind: 'job', sourceId: idOf('/media/a.mkv'), job: {} as never }
      const close = vi.spyOn(editor, 'close')
      await sources.remove(idOf('/media/b.mkv'))
      expect(sources.activeId).toBe(idOf('/media/a.mkv'))
      expect(close).not.toHaveBeenCalled()
    })

    it('removes a source the server forgot already, without a toast', async () => {
      server.on(`DELETE /api/sources/${idOf('/media/a.mkv')}`, () =>
        problem(404, 'source.unknown', 'No source'),
      )
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv'])
      await sources.remove(idOf('/media/a.mkv'))
      expect(sources.entries).toEqual([])
      expect(useToastStore().items).toEqual([])
    })

    it('keeps a source the server refused to forget, shows why and rejects', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      server.on(`DELETE /api/sources/${idOf('/media/a.mkv')}`, () =>
        problem(500, 'server.error', 'It broke'),
      )
      await expect(
        sources.removeMany([idOf('/media/a.mkv'), idOf('/media/b.mkv')]),
      ).rejects.toBeInstanceOf(ApiError)
      expect(sources.entries.map((entry) => entry.path)).toEqual(['/media/a.mkv'])
      expect(useToastStore().items).toEqual([expect.objectContaining({ summary: 'It broke' })])
    })
  })

  describe('ensure', () => {
    it('gives an open source without a request', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv'])
      const before = server.requests.length
      expect((await sources.ensure('/media/a.mkv')).id).toBe(idOf('/media/a.mkv'))
      expect(server.requests).toHaveLength(before)
    })

    it('probes a path that is not open and leaves the selection to the caller', async () => {
      const sources = useSourcesStore()
      const entry = await sources.ensure('/media/c.mkv')
      expect(entry).toMatchObject({ id: idOf('/media/c.mkv'), path: '/media/c.mkv' })
      expect(sources.activeId).toBeNull()
      expect(editorOpen).not.toHaveBeenCalled()
    })

    it('rejects when the path gives no source', async () => {
      await expect(useSourcesStore().ensure('/media/gone.mkv')).rejects.toBeInstanceOf(
        SourceOpenError,
      )
    })
  })

  describe('after a server restart', () => {
    it('probes every open path again in one task and keeps the active source', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv', '/media/c.mkv'])
      await sources.select(idOf('/media/b.mkv'))
      server.registry = []
      server.files.delete('/media/c.mkv')
      await sources.onServerRestart()
      expect(server.last().request.body).toEqual({
        paths: ['/media/a.mkv', '/media/b.mkv', '/media/c.mkv'],
        recursive: false,
      })
      expect(sources.activeId).toBe(idOf('/media/b.mkv'))
      expect(sources.entries.map((entry) => [entry.path, entry.source !== null])).toEqual([
        ['/media/a.mkv', true],
        ['/media/b.mkv', true],
        ['/media/c.mkv', false],
      ])
    })

    it('does nothing without open sources', async () => {
      await useSourcesStore().onServerRestart()
      expect(server.requests).toEqual([])
    })
  })

  describe('refresh', () => {
    it('takes the server’s copies and probes again the sources it forgot', async () => {
      const sources = useSourcesStore()
      await sources.open(['/media/a.mkv', '/media/b.mkv'])
      server.registry = [{ id: idOf('/media/a.mkv'), path: '/media/a.mkv', source: null }]
      await sources.refresh()
      expect(server.last().request.body).toEqual({ paths: ['/media/b.mkv'], recursive: false })
      expect(sources.entries.map((entry) => [entry.path, entry.source !== null])).toEqual([
        ['/media/a.mkv', false],
        ['/media/b.mkv', true],
      ])
    })
  })

  describe('pick', () => {
    it('opens the files the platform’s picker gives', async () => {
      const pickFiles = vi.spyOn(platform, 'pickFiles').mockResolvedValue(['/media/a.mkv'])
      const sources = useSourcesStore()
      await sources.pick()
      expect(pickFiles).toHaveBeenCalledWith({ multiple: true })
      expect(sources.entries.map((entry) => entry.path)).toEqual(['/media/a.mkv'])
    })

    it('opens the folder the platform’s folder picker gives, with its subfolders when asked', async () => {
      server.folders.set('/media/show', ['/media/a.mkv', '/media/b.mkv'])
      vi.spyOn(platform, 'pickFolder').mockResolvedValue('/media/show')
      const sources = useSourcesStore()
      await sources.pickFolder({ recursive: true })
      expect(server.last().request.body).toEqual({ paths: ['/media/show'], recursive: true })
      expect(sources.entries).toHaveLength(2)
    })

    it('sends nothing when the folder picker was cancelled', async () => {
      vi.spyOn(platform, 'pickFolder').mockResolvedValue(null)
      await useSourcesStore().pickFolder()
      expect(server.requests).toEqual([])
    })
  })

  describe('reload', () => {
    const a = idOf('/media/a.mkv')
    const b = idOf('/media/b.mkv')

    it('puts the server’s copy of the source in its place; the selection and the editor stay', async () => {
      const sources = await openTwo()
      server.on(`GET /api/sources/${b}`, source('/media/b.mkv', ['measured']))
      server.groupings.push({ groups: [group('Both', [{ path: '/media/a.mkv' }])], issues: [] })
      await sources.reload(b)
      expect(sources.entries.map((entry) => [entry.id, entry.source?.warnings])).toEqual([
        [a, []],
        [b, ['measured']],
      ])
      expect(sources.activeId).toBe(a)
      expect(editorOpen).not.toHaveBeenCalled()
      // Measured values change the roles, which the grouping compares.
      expect(sources.grouping?.groups?.map((g) => g.name)).toEqual(['Both'])
    })

    it('probes a source the server forgot again', async () => {
      const sources = await openTwo()
      server.on(`GET /api/sources/${b}`, () => problem(404, 'source.unknown', `No source ${b}`))
      server.files.set('/media/b.mkv', source('/media/b.mkv', ['probed again']))
      await sources.reload(b)
      expect(server.last().request.body).toEqual({ paths: ['/media/b.mkv'], recursive: false })
      expect(sources.entries.map((entry) => [entry.id, entry.source?.warnings])).toEqual([
        [a, []],
        [b, ['probed again']],
      ])
      expect(useToastStore().items).toEqual([])
    })

    it('marks a source whose file changed as not known, as refresh does', async () => {
      const sources = await openTwo()
      server.on(`GET /api/sources/${b}`, () =>
        problem(409, 'source.stale', 'The file changed or is gone since it was probed'),
      )
      await sources.reload(b)
      expect(sources.entries.map((entry) => [entry.id, entry.source === null])).toEqual([
        [a, false],
        [b, true],
      ])
      expect(useToastStore().items).toEqual([])
    })

    it('shows another refusal as a toast, rejects and leaves the source as it was', async () => {
      const sources = await openTwo()
      const before = sources.entries[1]
      server.on(`GET /api/sources/${b}`, () => problem(500, 'internal', 'Server error'))
      await expect(sources.reload(b)).rejects.toBeInstanceOf(ApiError)
      expect(sources.entries[1]).toBe(before)
      expect(useToastStore().items.map((toast) => toast.summary)).toEqual(['Server error'])
    })

    it('asks nothing for a source that is not open', async () => {
      const sources = await openTwo()
      await sources.reload('other')
      expect(server.requests).toEqual([])
    })
  })
})
