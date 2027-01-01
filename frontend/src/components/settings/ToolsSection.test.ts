import { type DOMWrapper, flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { EncoderStatus, SystemInfo, TaskInfo } from '@/api/types'
import { useSettingsStore } from '@/stores/settings'
import { useSystemStore } from '@/stores/system'
import { useTasksStore } from '@/stores/tasks'

import { mountSettings, refusal, systemInfo } from './testing'
import ToolsSection from './ToolsSection.vue'

const mounted: VueWrapper[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function mountTools(info: SystemInfo, overrides: Record<string, string> = {}) {
  const result = await mountSettings(ToolsSection, { info })
  mounted.push(result.wrapper)
  const settings = useSettingsStore()
  if (settings.settings?.tools) Object.assign(settings.settings.tools, overrides)
  Object.assign(result.server.document.tools ?? {}, overrides)
  await flushPromises()
  const system = useSystemStore()
  /** The tools the next re-scan finds. */
  let next: SystemInfo['tools'] = info.tools
  system.rescanTools = vi.fn<() => Promise<void>>(async () => {
    system.info = { ...(system.info as SystemInfo), tools: next }
  })
  return {
    ...result,
    system,
    row: (name: string) => result.wrapper.find(`[data-tool="${name}"]`),
    findsNext(tools: SystemInfo['tools']) {
      next = tools
    },
  }
}

/** Shows the field of a tool that has no path of its own yet. */
async function setPath(row: DOMWrapper<Element>): Promise<void> {
  await row.find('[data-action="set-path"]').trigger('click')
  await flushPromises()
}

function ended(state: TaskInfo['state'], extra: Partial<TaskInfo> = {}): TaskInfo {
  return { id: 'fetch-1', kind: 'tools_fetch', state, ...extra } as TaskInfo
}

function fetchEnds(
  system: ReturnType<typeof useSystemStore>,
  state: TaskInfo['state'],
  extra: Partial<TaskInfo> = {},
) {
  system.fetchTools = vi.fn<(build?: string) => Promise<TaskInfo>>(async () => {
    const task = ended(state, extra)
    useTasksStore().tasks = { 'fetch-1': task }
    return task
  })
}

describe('the Tools section', () => {
  it('shows FFmpeg and FFprobe with their status, version and where each comes from', async () => {
    const { row, wrapper } = await mountTools(
      systemInfo(
        {},
        {
          ffprobe: {
            status: 'missing',
            origin: null,
            path: null,
            version: null,
            reason: 'ffprobe was not found.',
          },
        },
      ),
    )
    const rows = wrapper.findAll('[data-tool]').map((found) => found.attributes('data-tool'))
    expect(rows).toEqual(['ffmpeg', 'ffprobe'])
    expect(wrapper.find('.tools-section__programs').text()).toContain(
      'Where ffmpeg and ffprobe come from',
    )
    expect(row('ffmpeg').text()).toContain('Found')
    expect(row('ffmpeg').text()).toContain('9.0.2')
    expect(row('ffmpeg').find('[data-field="origin"]').text()).toBe('System PATH')
    expect(row('ffprobe').text()).toContain('Missing')
    expect(row('ffprobe').find('[data-tone]').attributes('data-tone')).toBe('error')
    expect(row('ffprobe').find('[data-field="origin"]').text()).toBe('Not found anywhere')
    expect(row('ffprobe').find('[data-field="reason"]').text()).toBe('ffprobe was not found.')
  })

  it('shows an environment override without a field, says which variable to change', async () => {
    const env = { origin: 'env' as const, path: '/opt/ff/ffmpeg' }
    const { row, wrapper } = await mountTools(
      systemInfo(
        { mode: 'desktop' },
        { ffmpeg: env, ffprobe: { ...env, path: '/opt/ff/ffprobe' } },
      ),
    )
    expect(row('ffmpeg').find('[data-field="override"]').exists()).toBe(false)
    expect(row('ffmpeg').find('[data-action="set-path"]').exists()).toBe(false)
    expect(row('ffmpeg').find('[data-field="path"]').text()).toBe('/opt/ff/ffmpeg')
    expect(row('ffmpeg').find('[data-field="note"]').text()).toContain('REFRAME_FFMPEG')
    expect(row('ffmpeg').find('[data-field="origin"]').text()).toContain('REFRAME_FFMPEG')
    expect(row('ffmpeg').find('[data-action="remove"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="override-note"]').text()).toBe(
      'The environment variables REFRAME_FFMPEG and REFRAME_FFPROBE decide which FFmpeg is used. ' +
        'To use a build, unset them and restart Reframe.',
    )
  })

  it('folds the programs away until the user opens them', async () => {
    const { wrapper } = await mountTools(systemInfo())
    const toggle = wrapper.find('[data-action="toggle-programs"]')
    const body = document.getElementById(toggle.attributes('aria-controls') ?? '')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(body?.style.display).toBe('none')
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(body?.style.display).toBe('')
  })

  it('opens the programs when one does not work, and keeps them open once it does', async () => {
    const { wrapper, system } = await mountTools(systemInfo())
    const expanded = () =>
      wrapper.find('[data-action="toggle-programs"]').attributes('aria-expanded')
    const good = system.info as SystemInfo
    system.info = { ...good, tools: systemInfo({}, { ffmpeg: { status: 'missing' } }).tools }
    await flushPromises()
    expect(expanded()).toBe('true')
    system.info = good
    await flushPromises()
    expect(expanded()).toBe('true')
  })

  it('shows the field for a first path only on request, and Cancel takes it away', async () => {
    const { row, server, wrapper } = await mountTools(systemInfo({ mode: 'desktop' }))
    await wrapper.find('[data-action="toggle-programs"]').trigger('click')
    const field = () => row('ffmpeg').find('[data-field="override"]')
    expect(field().exists()).toBe(false)
    await setPath(row('ffmpeg'))
    expect(document.activeElement).toBe(field().element)
    await field().setValue('/opt/x')
    await row('ffmpeg').find('[data-action="cancel-path"]').trigger('click')
    await flushPromises()
    expect(field().exists()).toBe(false)
    expect(server.patches).toEqual([])
    await setPath(row('ffmpeg'))
    expect((field().element as HTMLInputElement).value).toBe('')
  })

  it('offers no path in a browser, which cannot set one', async () => {
    const { row } = await mountTools(systemInfo({ mode: 'web' }))
    expect(row('ffmpeg').find('[data-field="override"]').exists()).toBe(false)
    expect(row('ffmpeg').find('[data-action="set-path"]').exists()).toBe(false)
    expect(row('ffmpeg').find('[data-field="note"]').text()).toContain('REFRAME_FFMPEG')
  })

  it.each([true, false])('disables Set path with read-only settings: %s', async (locked) => {
    const { row } = await mountTools(systemInfo({ mode: 'desktop', settings_read_only: locked }))
    expect('disabled' in row('ffmpeg').find('[data-action="set-path"]').attributes()).toBe(locked)
  })

  it('names a bundled ffmpeg as a build that Reframe installed', async () => {
    const { row } = await mountTools(
      systemInfo({ mode: 'desktop' }, { ffmpeg: { origin: 'bundled', bundled: true } }),
    )
    expect(row('ffmpeg').find('[data-field="origin"]').text()).toBe('Installed by Reframe')
  })

  it('keeps an ffprobe found next to an overridden ffmpeg editable', async () => {
    const { row } = await mountTools(
      systemInfo(
        { mode: 'desktop' },
        { ffmpeg: { origin: 'env' }, ffprobe: { origin: 'env', next_to_ffmpeg: true } },
      ),
    )
    await setPath(row('ffprobe'))
    expect(row('ffprobe').find('[data-field="override"]').attributes('readonly')).toBeUndefined()
  })

  it('in web mode shows the path read-only and Test only checks the tools again', async () => {
    const { row, server, system } = await mountTools(systemInfo({ mode: 'web' }), {
      ffmpeg: '/opt/ffmpeg',
    })
    expect(row('ffmpeg').find('[data-field="override"]').attributes('readonly')).toBeDefined()
    expect(row('ffmpeg').find('[data-field="note"]').text()).toContain('REFRAME_FFMPEG')
    await row('ffmpeg').find('[data-action="test"]').trigger('click')
    await flushPromises()
    expect(system.rescanTools).toHaveBeenCalledTimes(1)
    expect(server.patches).toEqual([])
    expect(row('ffmpeg').find('[data-field="outcome"]').text()).toBe('Works: version 9.0.2')
  })

  it('removes a Settings path in web mode and checks the tools again', async () => {
    const { row, server, system } = await mountTools(systemInfo({ mode: 'web' }), {
      ffprobe: '/opt/ffprobe',
    })
    await row('ffprobe').find('[data-action="remove"]').trigger('click')
    await flushPromises()
    expect(server.patches).toEqual([[{ op: 'replace', path: '/tools/ffprobe', value: null }]])
    expect(system.rescanTools).toHaveBeenCalledTimes(1)
  })

  it('tests a new path: saves it, checks the tools, and offers to put back the old one when it fails', async () => {
    const { row, server, system, findsNext } = await mountTools(systemInfo({ mode: 'desktop' }), {
      ffmpeg: '/opt/old/ffmpeg',
    })
    findsNext(
      systemInfo(
        {},
        {
          ffmpeg: {
            status: 'missing',
            origin: 'settings',
            path: '/wrong/ffmpeg',
            reason: 'the file does not exist',
          },
        },
      ).tools,
    )
    await row('ffmpeg').find('[data-field="override"]').setValue('/wrong/ffmpeg')
    await row('ffmpeg').find('[data-action="test"]').trigger('click')
    await flushPromises()

    expect(server.patches).toEqual([
      [{ op: 'replace', path: '/tools/ffmpeg', value: '/wrong/ffmpeg' }],
    ])
    expect(system.rescanTools).toHaveBeenCalledTimes(1)
    const outcome = row('ffmpeg').find('[data-field="outcome"]')
    expect(outcome.text()).toContain('Does not work: the file does not exist')
    const putBack = row('ffmpeg').find('[data-action="put-back"]')
    expect(putBack.text()).toBe('Put back /opt/old/ffmpeg')

    findsNext(systemInfo().tools)
    await putBack.trigger('click')
    await flushPromises()
    expect(server.patches.at(-1)).toEqual([
      { op: 'replace', path: '/tools/ffmpeg', value: '/opt/old/ffmpeg' },
    ])
    expect(system.rescanTools).toHaveBeenCalledTimes(2)
    expect((row('ffmpeg').find('[data-field="override"]').element as HTMLInputElement).value).toBe(
      '/opt/old/ffmpeg',
    )
    expect(row('ffmpeg').find('[data-action="put-back"]').exists()).toBe(false)
  })

  it('offers automatic discovery back when a first path fails', async () => {
    const { row, findsNext } = await mountTools(systemInfo({ mode: 'desktop' }))
    findsNext(systemInfo({}, { ffmpeg: { status: 'broken', reason: 'not a program' } }).tools)
    await setPath(row('ffmpeg'))
    await row('ffmpeg').find('[data-field="override"]').setValue('/tmp/x')
    await row('ffmpeg').find('[data-action="test"]').trigger('click')
    await flushPromises()
    expect(row('ffmpeg').find('[data-action="put-back"]').text()).toBe('Put back automatic')
  })

  it('tests an unchanged path without saving, and a working new path offers nothing to put back', async () => {
    const { row, server, system } = await mountTools(systemInfo({ mode: 'desktop' }))
    await setPath(row('ffmpeg'))
    await row('ffmpeg').find('[data-action="test"]').trigger('click')
    await flushPromises()
    expect(server.patches).toEqual([])
    expect(system.rescanTools).toHaveBeenCalledTimes(1)

    await row('ffmpeg').find('[data-field="override"]').setValue('/opt/good/ffmpeg')
    await row('ffmpeg').find('[data-action="test"]').trigger('click')
    await flushPromises()
    expect(server.patches).toHaveLength(1)
    expect(row('ffmpeg').find('[data-field="outcome"]').text()).toContain('Works')
    expect(row('ffmpeg').find('[data-action="put-back"]').exists()).toBe(false)
  })

  it('shows a refused path at its field and does not check the tools', async () => {
    const { row, server, system } = await mountTools(systemInfo({ mode: 'desktop' }))
    server.refuse = () =>
      refusal(403, 'settings.tools_forbidden', 'A web client cannot choose the programs', 'Set it.')
    await setPath(row('ffmpeg'))
    await row('ffmpeg').find('[data-field="override"]').setValue('/opt/x')
    await row('ffmpeg').find('[data-action="test"]').trigger('click')
    await flushPromises()
    expect(row('ffmpeg').find('.rf-field__issue').text()).toContain(
      'A web client cannot choose the programs. Set it.',
    )
    expect(system.rescanTools).not.toHaveBeenCalled()
    expect(row('ffmpeg').find('[data-field="outcome"]').exists()).toBe(false)
  })

  it('shows the download progress of its task', async () => {
    const { wrapper, system } = await mountTools(systemInfo())
    system.toolsFetch = 'fetch-2'
    useTasksStore().tasks = {
      'fetch-2': {
        id: 'fetch-2',
        kind: 'tools.fetch',
        state: 'running',
        progress: 37,
      } as TaskInfo,
    }
    await flushPromises()
    expect(wrapper.find('[role="progressbar"]').attributes('aria-valuenow')).toBe('37')
  })

  it.each([
    [12.345678901234567, '12.35%', '12.35'],
    [40, '40.00%', '40'],
  ])('shows a progress of %f with two decimals', async (progress, label, now) => {
    const { wrapper, system } = await mountTools(systemInfo())
    system.toolsFetch = 'fetch-2'
    useTasksStore().tasks = {
      'fetch-2': { id: 'fetch-2', kind: 'tools_fetch', state: 'running', progress } as TaskInfo,
    }
    await flushPromises()
    const bar = wrapper.find('[role="progressbar"]')
    expect(bar.text()).toBe(label)
    expect(bar.attributes('aria-valuenow')).toBe(now)
  })

  it('names each row’s field and buttons by its tool, so that no two of them share a name', async () => {
    const bundled = { bundled: true, origin: 'settings' as const }
    const { wrapper, row } = await mountTools(
      systemInfo(
        { mode: 'desktop' },
        { ffmpeg: { ...bundled, path: '/usr/bin/ffmpeg' }, ffprobe: { origin: 'settings' } },
      ),
      { ffmpeg: '/usr/bin/ffmpeg', ffprobe: '/opt/ffprobe' },
    )
    const name = (selector: string) => row('ffmpeg').find(selector).attributes('aria-label')
    expect(name('[data-field="override"]')).toBe('Path override for ffmpeg')
    expect(name('[data-action="test"]')).toBe('Test ffmpeg')
    expect(name('[data-action="use-bundled"]')).toBe('Use bundled ffmpeg')
    expect(row('ffprobe').find('[data-action="remove"]').attributes('aria-label')).toBe(
      'Remove override for ffprobe',
    )
    const names = wrapper
      .findAll('.tool-row input, .tool-row button')
      .map((control) => control.attributes('aria-label') ?? control.text())
    expect(new Set(names).size).toBe(names.length)
  })

  describe('Use bundled, with a bundled build', () => {
    const bundledFfmpeg = { bundled: true, origin: 'bundled' as const }

    it('removes the Settings paths of ffmpeg and ffprobe together, with no download', async () => {
      const { row, server, system } = await mountTools(
        systemInfo(
          { mode: 'desktop' },
          {
            ffmpeg: { ...bundledFfmpeg, origin: 'settings', path: '/usr/bin/ffmpeg' },
            ffprobe: { ...bundledFfmpeg, origin: 'settings', path: '/usr/bin/ffprobe' },
          },
        ),
        { ffmpeg: '/usr/bin/ffmpeg', ffprobe: '/usr/bin/ffprobe' },
      )
      fetchEnds(system, 'done')
      expect(row('ffmpeg').find('[data-action="remove"]').exists()).toBe(false)

      await row('ffprobe').find('[data-action="use-bundled"]').trigger('click')
      await flushPromises()
      expect(system.fetchTools).not.toHaveBeenCalled()
      expect(server.patches).toEqual([
        [
          { op: 'replace', path: '/tools/ffmpeg', value: null },
          { op: 'replace', path: '/tools/ffprobe', value: null },
        ],
      ])
      expect(system.rescanTools).toHaveBeenCalledTimes(1)
      expect(row('ffmpeg').find('[data-field="override"]').exists()).toBe(false)
      expect(row('ffmpeg').find('[data-action="set-path"]').exists()).toBe(true)
    })

    it('is not offered when the bundled build is in use already, or the environment sets the tool', async () => {
      const { row } = await mountTools(
        systemInfo(
          { mode: 'desktop' },
          {
            ffmpeg: bundledFfmpeg,
            ffprobe: { ...bundledFfmpeg, origin: 'env', path: '/env/ffprobe' },
          },
        ),
        { ffprobe: '/opt/ffprobe' },
      )
      expect(row('ffmpeg').find('[data-action="use-bundled"]').exists()).toBe(false)
      expect(row('ffprobe').find('[data-action="use-bundled"]').exists()).toBe(false)
    })

    it('is offered only on a row whose own tool has a Settings path', async () => {
      const { row, server } = await mountTools(
        systemInfo(
          { mode: 'desktop' },
          {
            ffmpeg: bundledFfmpeg,
            ffprobe: { ...bundledFfmpeg, origin: 'settings', path: '/opt/ff/ffprobe' },
          },
        ),
        { ffprobe: '/opt/ff/ffprobe' },
      )
      expect(row('ffmpeg').find('[data-action="use-bundled"]').exists()).toBe(false)
      expect(row('ffprobe').find('[data-field="bundled-note"]').exists()).toBe(false)

      await row('ffprobe').find('[data-action="use-bundled"]').trigger('click')
      await flushPromises()
      expect(server.patches).toEqual([[{ op: 'replace', path: '/tools/ffprobe', value: null }]])
    })

    it('says that the reset removes the other FFmpeg path too', async () => {
      const { row } = await mountTools(
        systemInfo(
          { mode: 'desktop' },
          {
            ffmpeg: { ...bundledFfmpeg, origin: 'settings' },
            ffprobe: { ...bundledFfmpeg, origin: 'settings' },
          },
        ),
        { ffmpeg: '/opt/ff/ffmpeg', ffprobe: '/opt/ff/ffprobe' },
      )
      expect(row('ffmpeg').find('[data-field="bundled-note"]').text()).toBe(
        'Use bundled also removes the path of ffprobe.',
      )
      expect(row('ffprobe').find('[data-field="bundled-note"]').text()).toBe(
        'Use bundled also removes the path of ffmpeg.',
      )
    })

    it('shows a refused reset at the field and does not check the tools', async () => {
      const { row, server, system } = await mountTools(
        systemInfo({ mode: 'desktop' }, { ffprobe: { bundled: true, origin: 'settings' } }),
        { ffprobe: '/opt/ffprobe' },
      )
      server.refuse = () => refusal(409, 'settings.conflict', 'The settings changed', 'Try again.')
      await row('ffprobe').find('[data-action="use-bundled"]').trigger('click')
      await flushPromises()
      expect(row('ffprobe').find('.rf-field__issue').text()).toContain(
        'The settings changed. Try again.',
      )
      expect(system.rescanTools).not.toHaveBeenCalled()
    })
  })
})

function status(id: string, extra: Partial<EncoderStatus>): EncoderStatus {
  return { id, state: 'unavailable', hardware: true, build_mismatch: false, ...extra }
}

describe('the build mismatch', () => {
  it('names each encoder that another build can make available, with its reason', async () => {
    const { wrapper, system } = await mountTools(systemInfo({ mode: 'desktop' }))
    system.capabilities = {
      detecting: false,
      encoders: {
        hevc_nvenc: status('hevc_nvenc', {
          reason: 'NVIDIA driver too old: NVENC needs driver 610.00 or newer',
          build_mismatch: true,
        }),
        h264_qsv: status('h264_qsv', { reason: 'No Intel GPU' }),
      },
    } as never
    await flushPromises()
    const notice = wrapper.find('[data-field="mismatch-notice"]')
    expect(notice.text()).toContain('need newer system software than this FFmpeg build expects')
    expect(notice.findAll('[data-encoder]').map((item) => item.text())).toEqual([
      'hevc_nvenc: NVIDIA driver too old: NVENC needs driver 610.00 or newer',
    ])
  })

  it('shows no notice without a build mismatch', async () => {
    const { wrapper } = await mountTools(systemInfo())
    expect(wrapper.find('[data-field="mismatch-notice"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="installed-build"]').exists()).toBe(false)
  })
})
