import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, reactive } from 'vue'

import { ApiError, configureClient } from '@/api/client'
import { deferred, FakeServer } from '@/api/testing/fakes'
import type {
  BatchGroup,
  BatchResolution,
  Definitions,
  JobSettings,
  Language,
  QueueJob,
  Resolution,
  SourceEntry,
} from '@/api/types'
import QueueGroupDialog from '@/components/matrix/QueueGroupDialog.vue'
import {
  animeResolution,
  animeSources,
  fixedE11,
  sourceIdOf,
  withRow,
} from '@/components/matrix/testing'
import { createAppI18n } from '@/i18n'
import type { EditorTarget, MatrixOptions } from '@/stores/editor'
import { useQueueStore } from '@/stores/queue'
import { useSystemStore } from '@/stores/system'
import { useTasksStore } from '@/stores/tasks'
import { useToastStore } from '@/stores/toasts'
import { useUiStore } from '@/stores/ui'

import { type QueueGroup, useQueueGroup } from './useQueueGroup'

const DETECTION_CANCELLED = 'batch.detection_cancelled'

// Test doubles of the editor and sources stores: the members their contracts give.
const editor = reactive({
  target: null as EditorTarget | null,
  group: null as BatchGroup | null,
  editGroup: vi.fn<(groupId: string) => Promise<boolean>>(async () => true),
  resolveNow: vi.fn<(options?: MatrixOptions) => Promise<BatchResolution>>(),
  resolveGroup: vi.fn<(groupId: string, options?: MatrixOptions) => Promise<BatchResolution>>(),
  groupQueued: vi.fn<(matrix: BatchResolution) => void>(),
})
const sources = reactive({ entries: [] as SourceEntry[] })
vi.mock('@/stores/editor', () => ({
  useEditorStore: () => editor,
  DETECTION_CANCELLED: 'batch.detection_cancelled',
}))
vi.mock('@/stores/sources', () => ({ useSourcesStore: () => sources }))

function editing(groupId: string): EditorTarget {
  return {
    kind: 'group',
    groupId,
    sourceId: sourceIdOf(1),
    job: {} as never,
    template: {} as never,
    presetId: null,
    overrides: {},
    scope: 'group',
  }
}

let server: FakeServer
const mounted: { unmount(): void }[] = []

function queued(job: JobSettings, extra: Partial<QueueJob> = {}): QueueJob {
  return {
    id: `job-${job.source.path}`,
    position: 0,
    state: 'waiting',
    settings: job,
    created_at: '2026-11-01T10:00:00Z',
    ...extra,
  } as QueueJob
}

/** The composable, and the dialog that answers its question. */
function setup(): QueueGroup {
  let result: QueueGroup | undefined
  const Host = defineComponent({
    setup() {
      result = useQueueGroup()
      return () => h(QueueGroupDialog)
    },
  })
  mounted.push(
    mount(Host, {
      attachTo: document.body,
      global: { plugins: [createAppI18n(), [PrimeVue, { theme: 'none' }]] },
    }),
  )
  return result as QueueGroup
}

function queueBodies(): JobSettings[][] {
  return server.requests
    .filter((request) => request.method === 'POST' && request.path === '/api/queue')
    .map((request) => (request.body as { jobs: JobSettings[] }).jobs)
}

function outputs(jobs: JobSettings[] | undefined): string[] {
  return (jobs ?? []).map((job) => (job.output?.path ?? '').replace('/output/', ''))
}

function toasts() {
  return useToastStore().items.map(({ severity, summary, detail }) => ({
    severity,
    summary,
    detail,
  }))
}

function button(role: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(`[data-role="${role}"]`)
  if (!found) throw new Error(`no ${role}`)
  return found
}

beforeEach(() => {
  setActivePinia(createPinia())
  editor.target = editing('g1')
  editor.group = animeResolution().group ?? null
  editor.editGroup.mockClear()
  editor.groupQueued.mockClear()
  editor.resolveGroup.mockReset()
  editor.resolveNow.mockReset()
  editor.resolveNow.mockImplementation(async () => withRow(animeResolution(), fixedE11()))
  sources.entries = animeSources()
  server = new FakeServer()
    .on('GET /api/queue', { jobs: [] })
    .on('GET /api/power', { pending: null })
    .on('GET /api/settings', { schema_version: 1 })
    .on('POST /api/queue', (request) =>
      (request.body as { jobs: JobSettings[] }).jobs.map((job) => queued(job)),
    )
  configureClient({ baseUrl: 'http://server', token: 't', fetch: server.fetch })
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

describe('queueGroup without errors', () => {
  it('queues one job per file in episode order with their names, once, and says so', async () => {
    const group = setup()
    await group.queueGroup('g1')
    expect(editor.editGroup).not.toHaveBeenCalled()
    expect(editor.resolveNow).toHaveBeenCalledOnce()
    expect(editor.resolveNow).toHaveBeenCalledWith({
      detectCrop: true,
      onTask: expect.any(Function),
    })
    const bodies = queueBodies()
    expect(bodies).toHaveLength(1)
    expect(outputs(bodies[0])).toEqual([
      'Anime.Show.S01E01.Pilot.mkv',
      'Anime.Show.S01E02.Departure.mkv',
      'Anime.Show.S01E03.Storm.mkv',
      'Anime.Show.S01E04.Signal.mkv',
      'Anime.Show.S01E05.Echoes.mkv',
      'Anime.Show.S01E06.Harbor.mkv',
      'Anime.Show.S01E07.Embers.mkv',
      'Anime.Show.S01E08.Drift.mkv',
      'Anime.Show.S01E09.Lantern.mkv',
      'Anime.Show.S01E10.Tides.mkv',
      'Anime.Show.S01E11.Static.mkv',
      'Anime.Show.S01E12.Homecoming.mkv',
    ])
    expect(toasts()).toEqual([
      { severity: 'success', summary: '12 episodes queued', detail: undefined },
    ])
    expect(useToastStore().items[0]).toMatchObject({
      path: '/output',
      actions: ['start', 'openQueue', 'undo'],
    })
    expect(group.busy.value).toBe(false)
    expect(editor.groupQueued).toHaveBeenCalledOnce()
  })

  it('resolves a group that is not edited without editing it', async () => {
    editor.target = editing('other')
    editor.resolveGroup.mockImplementation(async () => withRow(animeResolution(), fixedE11()))
    await setup().queueGroup('g1')
    expect(editor.editGroup).not.toHaveBeenCalled()
    expect(editor.resolveNow).not.toHaveBeenCalled()
    expect(editor.resolveGroup).toHaveBeenCalledExactlyOnceWith('g1', {
      detectCrop: true,
      onTask: expect.any(Function),
    })
    expect(editor.target).toEqual(editing('other'))
    expect(queueBodies()).toHaveLength(1)
  })

  it('works when called outside a component, and shares the wait with every caller', async () => {
    const answer = deferred<BatchResolution>()
    editor.resolveNow.mockImplementation(() => answer.promise)
    const fromHandler = useQueueGroup()
    const first = fromHandler.queueGroup('g1')
    await useQueueGroup().queueGroup('g1')
    expect(useQueueGroup().busy.value).toBe(true)
    answer.resolve(withRow(animeResolution(), fixedE11()))
    await first
    expect(editor.resolveNow).toHaveBeenCalledOnce()
    expect(queueBodies()).toHaveLength(1)
    expect(toasts()).toEqual([
      { severity: 'success', summary: '12 episodes queued', detail: undefined },
    ])
  })

  it('does nothing on a second call while the first runs', async () => {
    const answer = deferred<BatchResolution>()
    editor.resolveNow.mockImplementation(() => answer.promise)
    const group = setup()
    const first = group.queueGroup('g1')
    expect(group.busy.value).toBe(true)
    await group.queueGroup('g1')
    answer.resolve(withRow(animeResolution(), fixedE11()))
    await first
    expect(editor.resolveNow).toHaveBeenCalledOnce()
    expect(queueBodies()).toHaveLength(1)
  })

  it('queues nothing when the resolve fails, says why, and can run again', async () => {
    editor.resolveNow.mockRejectedValueOnce(
      new ApiError(500, { title: 'No', detail: 'Broken', status: 500, code: 'x' } as never),
    )
    const group = setup()
    await group.queueGroup('g1')
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([{ severity: 'error', summary: 'No', detail: 'Broken' }])
    expect(group.busy.value).toBe(false)
    await group.queueGroup('g1')
    expect(queueBodies()).toHaveLength(1)
  })

  it('adds no toast when an edit did not reach the group: the edit showed its own', async () => {
    editor.resolveNow.mockRejectedValueOnce(
      new ApiError(0, {
        title: 'An edit did not reach the group',
        status: 0,
        code: 'edit.failed',
      } as never),
    )
    await setup().queueGroup('g1')
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([])
  })

  it('names the files that changed on disk when the resolve finds a changed file', async () => {
    const listed = animeSources()
    ;(listed[1] as SourceEntry).source = null
    // Another open file, not of the group, changed too.
    listed.push({ id: 'other', path: '/media/Other.mkv', source: null } as SourceEntry)
    server.on('GET /api/sources', listed)
    editor.resolveNow.mockRejectedValueOnce(
      new ApiError(409, {
        title: 'The file changed or is gone since it was probed',
        detail: 'Probe it again with POST /api/sources.',
        status: 409,
        code: 'source.stale',
      } as never),
    )
    await setup().queueGroup('g1')
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([
      {
        severity: 'error',
        summary: '1 file of the group changed since it was opened',
        detail:
          'Remove it from the sources and open it again:\nAnime.Show.S01E02.Departure.BluRay.x264-GRP.mkv',
      },
    ])
  })

  it('says what the queue did when it added some jobs as failed', async () => {
    server.on('POST /api/queue', (request) =>
      (request.body as { jobs: JobSettings[] }).jobs.map((job, index) =>
        queued(
          job,
          index < 2 ? { state: 'failed', error: 'Its output is already planned in the queue' } : {},
        ),
      ),
    )
    await setup().queueGroup('g1')
    expect(toasts()).toEqual([
      {
        severity: 'warn',
        summary: '10 of 12 episodes queued',
        detail: '2 episodes not queued: Its output is already planned in the queue',
      },
    ])
  })

  it('keeps the toast short when the queue adds every job as failed', async () => {
    server.on('POST /api/queue', (request) =>
      (request.body as { jobs: JobSettings[] }).jobs.map((job) =>
        queued(job, { state: 'failed', error: 'Planned already' }),
      ),
    )
    await setup().queueGroup('g1')
    const [toast] = toasts()
    expect(toast).toEqual({
      severity: 'warn',
      summary: '12 episodes not queued: Planned already',
      detail: undefined,
    })
    expect(useToastStore().items[0]?.actions).toEqual(['openQueue'])
  })

  it('says how many files are queued without part of their stale override', async () => {
    editor.resolveNow.mockImplementation(async () =>
      withRow(withRow(animeResolution(), fixedE11()), staleRow(3)),
    )
    await setup().queueGroup('g1')
    expect(queueBodies()[0]).toHaveLength(12)
    expect(toasts()).toEqual([
      {
        severity: 'warn',
        summary: '12 episodes queued',
        detail: expect.stringMatching(/^1 file is queued without part of its per-file changes/),
      },
    ])
  })
})

/** A detection that started task `t-crop` and waits for the test to end it. */
function detecting() {
  const answer = deferred<BatchResolution>()
  editor.resolveNow.mockImplementation((options) => {
    options?.onTask?.('t-crop')
    return answer.promise
  })
  return answer
}

function measuring(message: string, progress: number): void {
  useTasksStore().onTaskProgress({
    type: 'task.progress',
    task: { id: 't-crop', kind: 'batch_cropdetect', state: 'running', progress, message },
  })
}

describe('the crop detection before queueing', () => {
  it('says which file it measures while it runs, then queues', async () => {
    const answer = detecting()
    const group = setup()
    expect(group.detection.value).toBeNull()
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.detection.value).toEqual({ message: 'Detecting the crop…' })
    measuring('Detecting the crop: file 3 of 12', 100 * (2 / 12))
    expect(group.detection.value).toEqual({ message: 'Detecting the crop: file 3 of 12' })
    expect(queueBodies()).toEqual([])
    answer.resolve(withRow(animeResolution(), fixedE11()))
    await running
    expect(group.detection.value).toBeNull()
    expect(queueBodies()).toHaveLength(1)
  })

  it('Cancel cancels the task, and a cancelled detection queues nothing and says nothing', async () => {
    server.on('POST /api/tasks/t-crop/cancel', { cancelled: true })
    const answer = detecting()
    const group = setup()
    const running = group.queueGroup('g1')
    await flushPromises()
    measuring('Detecting the crop: file 1 of 12', 0)
    await group.cancelDetection()
    expect(
      server.requests.filter((request) => request.path === '/api/tasks/t-crop/cancel'),
    ).toHaveLength(1)
    answer.reject(
      new ApiError(0, { title: 'Cancelled', status: 0, code: DETECTION_CANCELLED } as never),
    )
    await running
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([])
    expect(group.detection.value).toBeNull()
    expect(group.busy.value).toBe(false)
  })

  it('queues nothing when Cancel comes as the detection ends', async () => {
    server.on('POST /api/tasks/t-crop/cancel', { cancelled: false })
    const answer = detecting()
    const group = setup()
    const running = group.queueGroup('g1')
    await flushPromises()
    const cancelled = group.cancelDetection()
    answer.resolve(withRow(animeResolution(), fixedE11()))
    await cancelled
    await running
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([])
    await group.queueGroup('g1')
    expect(queueBodies()).toHaveLength(1)
  })

  it('a failed detection queues nothing and says why', async () => {
    const answer = detecting()
    const group = setup()
    const running = group.queueGroup('g1')
    await flushPromises()
    answer.reject(
      new ApiError(0, {
        title: 'The crop of the group’s files could not be detected',
        detail: 'ffmpeg stopped',
        status: 0,
        code: 'batch.detection_failed',
      } as never),
    )
    await running
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([
      {
        severity: 'error',
        summary: 'The crop of the group’s files could not be detected',
        detail: 'ffmpeg stopped',
      },
    ])
    expect(group.detection.value).toBeNull()
  })
})

/** The group resolved with the crop of `episodes` not detected. */
function uncropped(...episodes: number[]): BatchResolution {
  let resolution = withRow(animeResolution(), fixedE11())
  for (const episode of episodes) resolution = withRow(resolution, uncroppedRow(episode))
  return resolution
}

describe('a crop that could not be detected', () => {
  it('is named in a warning with the reason, and the job is queued', async () => {
    editor.resolveNow.mockImplementation(async () => uncropped(2))
    await setup().queueGroup('g1')
    expect(queueBodies()[0]).toHaveLength(12)
    expect(toasts()).toEqual([
      {
        severity: 'warn',
        summary: 'Queued 12 jobs; the crop of 1 could not be detected',
        detail:
          'Anime.Show.S01E02.Departure.BluRay.x264-GRP.mkv: The crop of this file could not be detected, so it is not cropped: ffmpeg stopped',
      },
    ])
  })

  it('keeps the toast short when many crops could not be detected', async () => {
    editor.resolveNow.mockImplementation(async () => uncropped(1, 2, 3, 4, 5))
    await setup().queueGroup('g1')
    const [toast] = toasts()
    expect(toast?.summary).toBe('Queued 12 jobs; the crop of 5 could not be detected')
    expect(toast?.detail?.split('\n').map((line) => line.split(':')[0])).toEqual([
      'Anime.Show.S01E01.Pilot.BluRay.x264-GRP.mkv',
      'Anime.Show.S01E02.Departure.BluRay.x264-GRP.mkv',
      'Anime.Show.S01E03.Storm.BluRay.x264-GRP.mkv',
      '… and 2 more files are not cropped.',
    ])
  })

  it('is named next to the jobs the queue added as failed', async () => {
    editor.resolveNow.mockImplementation(async () => uncropped(4))
    server.on('POST /api/queue', (request) =>
      (request.body as { jobs: JobSettings[] }).jobs.map((job, index) =>
        queued(job, index === 0 ? { state: 'failed', error: 'Planned already' } : {}),
      ),
    )
    await setup().queueGroup('g1')
    const [toast] = toasts()
    expect(toast?.summary).toBe('11 of 12 episodes queued')
    expect(toast?.detail?.split('\n').map((line) => line.split(':')[0])).toEqual([
      'Anime.Show.S01E01.Pilot.BluRay.x264-GRP.mkv',
      'Anime.Show.S01E04.Signal.BluRay.x264-GRP.mkv',
    ])
  })
})

/** Episode `episode`'s row whose crop could not be detected. */
function uncroppedRow(episode: number): Resolution {
  const row = animeResolution().rows?.[episode - 1] as Resolution
  row.status = 'warning'
  row.issues = [
    ...(row.issues ?? []),
    {
      severity: 'warning',
      code: 'batch.crop_not_detected',
      path: 'dimensions.crop',
      message: 'The crop of this file could not be detected, so it is not cropped: ffmpeg stopped',
    },
  ]
  return row
}

/** Episode `episode`'s row with a stale override's warning. */
function staleRow(episode: number): Resolution {
  const row = animeResolution().rows?.[episode - 1] as Resolution
  row.status = 'warning'
  row.issues = [
    ...(row.issues ?? []),
    {
      severity: 'warning',
      code: 'batch.override_stale',
      path: 'override.job.audio.0',
      message: 'The override was made for another template.',
    },
  ]
  return row
}

async function asked(group: QueueGroup): Promise<{ running: Promise<boolean> }> {
  editor.resolveNow.mockImplementation(async () => animeResolution())
  const running = group.queueGroup('g1')
  await flushPromises()
  return { running }
}

describe('queueGroup with errors', () => {
  it('lists each file with errors and its first error, and queues nothing yet', async () => {
    const group = setup()
    const { running } = await asked(group)
    expect(group.question.value?.failed).toEqual([
      {
        sourceId: sourceIdOf(11),
        label: 'E11',
        message: 'No source track matches rule A2 eng DTS-HD MA→AAC 2.0, and the rule is required.',
      },
    ])
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('E11')
    expect(queueBodies()).toEqual([])
    button('cancel').click()
    await running
  })

  it('queues the valid files in episode order, skipping the others', async () => {
    const group = setup()
    const { running } = await asked(group)
    button('valid').click()
    await running
    const bodies = queueBodies()
    expect(bodies).toHaveLength(1)
    expect(outputs(bodies[0])).toHaveLength(11)
    expect(outputs(bodies[0])).not.toContain('Anime.Show.S01E11.Static.mkv')
    expect(outputs(bodies[0])[10]).toBe('Anime.Show.S01E12.Homecoming.mkv')
    expect(group.question.value).toBeNull()
    // The edits of the file with errors are only on the page.
    expect(editor.groupQueued).not.toHaveBeenCalled()
  })

  it('opens the matrix at the first file with errors and queues nothing', async () => {
    const group = setup()
    const { running } = await asked(group)
    button('matrix').click()
    await running
    expect(useUiStore().matrixOpen).toBe(true)
    expect(useUiStore().matrixFocus).toBe(sourceIdOf(11))
    expect(queueBodies()).toEqual([])
  })

  it('gives the first focus to queueing, the primary answer, and its other answers are quieter', async () => {
    const group = setup()
    const { running } = await asked(group)
    await vi.waitFor(() => expect(document.activeElement).toBe(button('valid')))
    expect(button('valid').className).not.toContain('p-button-secondary')
    expect(button('matrix').className).toContain('p-button-outlined')
    expect(button('cancel').className).toContain('p-button-text')
    button('cancel').click()
    await running
  })

  it('gives the first focus to Check group when no file can be queued', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => {
      const resolution = animeResolution()
      return { ...resolution, rows: (resolution.rows ?? []).slice(10, 11) }
    })
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.valid).toBe(0)
    expect(button('valid').disabled).toBe(true)
    await vi.waitFor(() => expect(document.activeElement).toBe(button('matrix')))
    button('cancel').click()
    await running
  })

  it('gives the focus back to what started it after Cancel and after queueing', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    const group = setup()
    // The button that started it is disabled while busy: the page has the focus meanwhile.
    editor.resolveNow.mockImplementation(async () => {
      opener.blur()
      return animeResolution()
    })
    async function answered(choice: string): Promise<void> {
      opener.focus()
      const running = group.queueGroup('g1')
      await vi.waitFor(() => expect(document.activeElement).toBe(button('valid')))
      button(choice).click()
      await running
      expect(document.activeElement).toBe(opener)
    }
    await answered('cancel')
    await answered('valid')
  })

  it('says how many valid files lose part of their stale override', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => withRow(animeResolution(), staleRow(3)))
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.stale).toBe(1)
    expect(document.querySelector('[data-role="stale"]')?.textContent).toContain(
      '1 of the valid files loses part of its per-file changes',
    )
    button('cancel').click()
    await running
  })

  it('queues nothing on Cancel, and a second call while asking does nothing', async () => {
    const group = setup()
    const { running } = await asked(group)
    await group.queueGroup('g1')
    button('cancel').click()
    await running
    expect(editor.resolveNow).toHaveBeenCalledOnce()
    expect(queueBodies()).toEqual([])
    expect(group.busy.value).toBe(false)
  })
})

/** An AAC stereo track of source stream `stream`, named as the source names it. */
function aac(stream: number) {
  return { source_stream: stream, action: 'encode', encoder: 'aac', mixdown: 'stereo' }
}

/**
 * E11 fixed; E05's A2 takes its commentary too, and E08's A1 takes no Japanese track. Their jobs
 * write what their cells took, as the server's resolve does.
 */
function differing(): BatchResolution {
  const resolution = withRow(animeResolution(), fixedE11())
  const rows = resolution.rows ?? []
  const match = (episode: number, rule: number) =>
    rows[episode - 1]?.matches?.find((found) => found.kind === 'audio' && found.rule === rule)
  const e05 = match(5, 1)
  const e08 = match(8, 0)
  if (!e05 || !e08) throw new Error('no audio match')
  e05.streams = [2, 3]
  e08.streams = [2]
  for (const [index, row] of rows.entries()) {
    if (!row.job) continue
    const streams = index === 4 ? [1, 2, 3] : index === 7 ? [2, 2] : [1, 2]
    row.job.audio = streams.map(aac) as JobSettings['audio']
  }
  return resolution
}

/** The definitions and languages that the dialog's sentences name tracks by. */
function systemData(): void {
  const system = useSystemStore()
  system.definitions = {
    audio_encoders: { aac: { label: 'AAC', codec: 'aac' } },
    mixdowns: { stereo: { label: 'Stereo', channels: 2 } },
  } as unknown as Definitions
  system.languages = [
    { tag: 'ja', iso639_2b: 'jpn', english_name: 'Japanese', native_name: '日本語' },
    { tag: 'en', iso639_2b: 'eng', english_name: 'English', native_name: 'English' },
  ] as unknown as Language[]
}

/** `row` with a warning that every row of the season has too. */
function downmixed(row: Resolution): Resolution {
  return {
    ...row,
    issues: [
      ...(row.issues ?? []),
      {
        severity: 'warning',
        code: 'audio.lossless_downmix',
        path: 'audio[0].mixdown',
        message: 'Audio track 1: lossless 5.1 (TrueHD) is downmixed to AAC Stereo at 160 kb/s.',
      },
    ],
  } as Resolution
}

describe('queueGroup with files that differ from the shown file', () => {
  it('says what each differing output gets, and queues all of them on Queue all', async () => {
    systemData()
    const group = setup()
    editor.resolveNow.mockImplementation(async () => differing())
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.failed).toEqual([])
    expect(group.question.value?.differing).toEqual([
      {
        sourceId: sourceIdOf(5),
        path: expect.stringContaining('E05'),
        label: 'E05',
        lines: ['The output also gets English AC-3 2.0 “Commentary” as AAC Stereo.'],
      },
      {
        sourceId: sourceIdOf(8),
        path: expect.stringContaining('E08'),
        label: 'E08',
        lines: [
          'The output also gets English DTS-HD MA 5.1 “English Dub” as AAC Stereo.',
          'The output has English “English Dub” audio only, without Japanese TrueHD 5.1 “Japanese”.',
        ],
      },
    ])
    const dialog = document.querySelector('[role="dialog"]')
    expect(dialog?.querySelector('.p-dialog-title')?.textContent).toBe('Episodes differ from E01')
    expect(dialog?.textContent).toContain('2 episodes differ from E01, the file the editor shows:')
    expect(queueBodies()).toEqual([])
    expect(button('valid').textContent?.trim()).toBe('Queue all')
    button('valid').click()
    await running
    expect(queueBodies()[0]).toHaveLength(12)
  })

  it('queues only the files like the shown one on Queue 10 like E01', async () => {
    systemData()
    const group = setup()
    editor.resolveNow.mockImplementation(async () => differing())
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.matching).toBe(10)
    expect(button('matching').textContent?.trim()).toBe('Queue 10 like E01')
    button('matching').click()
    await running
    expect(queueBodies()[0]).toHaveLength(10)
  })

  it('queues only the files like the shown one without asking, from the matrix', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => differing())
    await group.queueGroup('g1', { reviewed: true, matching: true })
    expect(group.question.value).toBeNull()
    expect(queueBodies()[0]).toHaveLength(10)
  })

  it('says that an output has no audio track, and which the shown file has', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => {
      const resolution = differing()
      const e08 = resolution.rows?.[7]
      if (e08?.job) e08.job.audio = []
      return resolution
    })
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.differing[1]?.lines).toEqual([
      'Has an extra audio track: eng DTS-HD MA 5.1 “English Dub”.',
      'The output has no audio track; E01 has jpn TrueHD 5.1 “Japanese”.',
    ])
    button('cancel').click()
    await running
  })

  it('names the warnings that every file shares, once', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => {
      const resolution = differing()
      return { ...resolution, rows: (resolution.rows ?? []).map(downmixed) }
    })
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.shared).toEqual([
      {
        message: 'Audio track 1: lossless 5.1 (TrueHD) is downmixed to AAC Stereo at 160 kb/s.',
        without: [],
      },
    ])
    expect(document.querySelector('[data-role="shared-title"]')?.textContent).toBe(
      'On all 12 episodes:',
    )
    expect(document.querySelector('[data-role="shared"]')?.textContent).toContain(
      'Warning: Audio track 1: lossless 5.1 (TrueHD) is downmixed',
    )
    button('cancel').click()
    await running
  })

  it('names a warning that one file lacks as the matrix does, with that file', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => {
      const resolution = differing()
      const rows = (resolution.rows ?? []).map((row, index) => (index === 3 ? row : downmixed(row)))
      return { ...resolution, rows }
    })
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.shared).toEqual([
      {
        message: 'Audio track 1: lossless 5.1 (TrueHD) is downmixed to AAC Stereo at 160 kb/s.',
        without: ['E04'],
      },
    ])
    expect(document.querySelector('[data-role="shared-title"]')?.textContent).toBe(
      'On most of the 12 episodes:',
    )
    expect(document.querySelector('[data-role="without"]')?.textContent).toBe('Not in E04.')
    button('cancel').click()
    await running
  })

  it('leaves out a warning that more than a quarter of the files lack', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => {
      const resolution = differing()
      const rows = (resolution.rows ?? []).map((row, index) => (index < 4 ? row : downmixed(row)))
      return { ...resolution, rows }
    })
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.shared).toEqual([])
    expect(document.querySelector('[data-role="shared"]')).toBeNull()
    button('cancel').click()
    await running
  })

  it('opens the matrix at the first file that differs', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => differing())
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(button('matrix').textContent?.trim()).toBe('Check group')
    button('matrix').click()
    await running
    expect(useUiStore().matrixFocus).toBe(sourceIdOf(5))
    expect(queueBodies()).toEqual([])
  })

  it('lists the files with errors and the files that differ in one question', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => {
      const resolution = differing()
      return withRow(resolution, animeResolution().rows?.[10] as Resolution)
    })
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.failed.map((file) => file.label)).toEqual(['E11'])
    expect(group.question.value?.differing.map((file) => file.label)).toEqual(['E05', 'E08'])
    expect(button('valid').textContent?.trim()).toBe('Queue the valid files, skip the others')
    button('cancel').click()
    await running
  })

  it('queues them without asking when the matrix showed them', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => differing())
    expect(await group.queueGroup('g1', { reviewed: true })).toBe(true)
    expect(group.question.value).toBeNull()
    expect(queueBodies()[0]).toHaveLength(12)
    expect(toasts()).toEqual([
      { severity: 'success', summary: '12 episodes queued', detail: undefined },
    ])
  })

  it('still asks about files with errors when the matrix showed the group', async () => {
    const group = setup()
    editor.resolveNow.mockImplementation(async () => animeResolution())
    const running = group.queueGroup('g1', { reviewed: true })
    await flushPromises()
    expect(group.question.value?.failed.map((file) => file.label)).toEqual(['E11'])
    expect(group.question.value?.differing).toEqual([])
    button('cancel').click()
    expect(await running).toBe(false)
  })
})

/** The queue with the jobs of `episodes` (from 1) of `resolution`, waiting unless `state`. */
function waiting(
  resolution: BatchResolution,
  episodes: number[],
  { change = false, state = 'waiting' }: { change?: boolean; state?: QueueJob['state'] } = {},
): void {
  useQueueStore().jobs = episodes.map((episode) => {
    const job = structuredClone(resolution.rows?.[episode - 1]?.job) as JobSettings
    if (change) job.preset_name = 'Another preset'
    return queued(job, { state })
  })
}

const SEASON = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]

describe('queueGroup with files in the queue already', () => {
  it('says at once that every file is in the queue, and asks nothing', async () => {
    const group = setup()
    const resolution = differing()
    editor.resolveNow.mockImplementation(async () => resolution)
    waiting(resolution, SEASON)
    expect(await group.queueGroup('g1')).toBe(false)
    expect(group.question.value).toBeNull()
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([
      {
        severity: 'warn',
        summary: '12 episodes not queued: already in the queue',
        detail: undefined,
      },
    ])
    expect(useToastStore().items[0]?.actions).toEqual(['openQueue'])
  })

  it('needs no crop detection when the matrix shows a group the queue has', async () => {
    const group = setup()
    const resolution = differing()
    waiting(resolution, SEASON)
    Object.assign(editor, { resolution, resolving: false, editing: false })
    try {
      expect(await group.queueGroup('g1')).toBe(false)
    } finally {
      Object.assign(editor, { resolution: undefined, resolving: undefined, editing: undefined })
    }
    expect(editor.resolveNow).not.toHaveBeenCalled()
    expect(toasts()[0]?.summary).toBe('12 episodes not queued: already in the queue')
  })

  it('says how many are in the queue in the question, and queues the others', async () => {
    const group = setup()
    const resolution = differing()
    editor.resolveNow.mockImplementation(async () => resolution)
    waiting(resolution, [1, 2, 3])
    const running = group.queueGroup('g1')
    await flushPromises()
    expect(group.question.value?.duplicates).toBe(3)
    expect(group.question.value?.valid).toBe(9)
    expect(document.querySelector('[data-role="duplicates"]')?.textContent?.trim()).toBe(
      '3 episodes are in the queue already and are not queued again.',
    )
    button('valid').click()
    expect(await running).toBe(true)
    expect(outputs(queueBodies()[0])).toHaveLength(9)
    expect(outputs(queueBodies()[0])[0]).toBe('Anime.Show.S01E04.Signal.mkv')
    expect(toasts()).toEqual([
      {
        severity: 'warn',
        summary: '9 of 12 episodes queued',
        detail: '3 episodes not queued: already in the queue',
      },
    ])
  })

  it('leaves out a file whose output a job with other settings writes, and says why', async () => {
    const group = setup()
    const resolution = withRow(animeResolution(), fixedE11())
    editor.resolveNow.mockImplementation(async () => resolution)
    waiting(resolution, [2], { change: true })
    expect(await group.queueGroup('g1')).toBe(true)
    expect(outputs(queueBodies()[0])).toHaveLength(11)
    expect(toasts()[0]?.summary).toBe('11 of 12 episodes queued')
    expect(toasts()[0]?.detail).toMatch(
      /E02.*: a job in the queue writes the same output with other settings$/,
    )
  })

  it('ignores the jobs that have ended', async () => {
    const group = setup()
    const resolution = withRow(animeResolution(), fixedE11())
    editor.resolveNow.mockImplementation(async () => resolution)
    waiting(resolution, [1, 2], { state: 'done' })
    await group.queueGroup('g1')
    expect(queueBodies()[0]).toHaveLength(12)
  })
})

/** The anime season resolved with one episode alone. */
function only(episode: number): BatchResolution {
  const resolution = animeResolution()
  return { ...resolution, rows: (resolution.rows ?? []).slice(episode - 1, episode) }
}

describe('queueFile', () => {
  it('queues the one file resolved alone with its crop detected, and says so', async () => {
    editor.resolveNow.mockImplementation(async () => only(2))
    const group = setup()
    await group.queueFile(sourceIdOf(2))
    expect(editor.resolveNow).toHaveBeenCalledExactlyOnceWith({
      detectCrop: true,
      only: sourceIdOf(2),
      onTask: expect.any(Function),
    })
    expect(queueBodies().map(outputs)).toEqual([['Anime.Show.S01E02.Departure.mkv']])
    expect(toasts()).toEqual([
      {
        severity: 'success',
        summary: 'Queued · Anime.Show.S01E02.Departure.mkv',
        detail: undefined,
      },
    ])
    expect(group.busy.value).toBe(false)
  })

  it('queues nothing for a file with errors and says why', async () => {
    editor.resolveNow.mockImplementation(async () => only(11))
    const group = setup()
    await group.queueFile(sourceIdOf(11))
    expect(queueBodies()).toEqual([])
    expect(toasts()).toEqual([
      {
        severity: 'warn',
        summary: 'Not added to the queue: the job has an error',
        detail: 'No source track matches rule A2 eng DTS-HD MA→AAC 2.0, and the rule is required.',
      },
    ])
  })

  it('does nothing while no group is edited', async () => {
    editor.target = null
    const group = setup()
    await group.queueFile(sourceIdOf(1))
    expect(editor.resolveNow).not.toHaveBeenCalled()
  })
})
