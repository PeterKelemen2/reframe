import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SystemInfo, TaskInfo } from '@/api/types'
import { platform } from '@/platform'
import { useSettingsStore } from '@/stores/settings'
import { useSystemStore } from '@/stores/system'
import { useTasksStore } from '@/stores/tasks'

import { mountSettings, systemInfo, toolBuilds } from './testing'
import ToolBuildPicker from './ToolBuildPicker.vue'

const mounted: VueWrapper[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function mountPicker(info: SystemInfo, overrides: Record<string, string> = {}) {
  const result = await mountSettings(ToolBuildPicker, { info })
  mounted.push(result.wrapper)
  const settings = useSettingsStore()
  if (settings.settings?.tools) Object.assign(settings.settings.tools, overrides)
  Object.assign(result.server.document.tools ?? {}, overrides)
  await flushPromises()
  const system = useSystemStore()
  system.rescanTools = vi.fn<() => Promise<void>>(async () => {
    system.info = { ...(system.info as SystemInfo) }
  })
  return {
    ...result,
    system,
  }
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

/** The download ends `done` with the server's masked result; then discovery finds `ffmpeg`. */
function installedThenFinds(
  system: ReturnType<typeof useSystemStore>,
  ffmpeg: Partial<SystemInfo['tools']['ffmpeg']>,
) {
  system.fetchTools = vi.fn<(build?: string) => Promise<TaskInfo>>(async () => {
    const info = system.info as SystemInfo
    system.info = {
      ...info,
      tools: { ...info.tools, ffmpeg: { ...info.tools.ffmpeg, ...ffmpeg } },
    }
    return ended('done', {
      result: {
        id: 'n9.0.2-17-g2a571b6068-20260930',
        build: 'default',
        version: 'n9.0.2-17-g2a571b6068-20260930',
        install_dir: '<data>/tools/builds/n9.0.2-17-g2a571b6068-20260930',
        ffmpeg: '<data>/tools/builds/n9.0.2-17-g2a571b6068-20260930/bin/ffmpeg',
        ffprobe: '<data>/tools/builds/n9.0.2-17-g2a571b6068-20260930/bin/ffprobe',
      },
    })
  })
}

describe('the build picker', () => {
  it('lists the offered builds with summary, size and licence, the default chosen', async () => {
    const { wrapper } = await mountPicker(systemInfo({ mode: 'desktop' }))
    const builds = wrapper.findAll('[data-build]').map((found) => found.attributes('data-build'))
    expect(builds).toEqual(['default', 'compat'])
    const first = wrapper.find('[data-build="default"]')
    expect(first.text()).toContain('Recommended')
    expect(first.text()).toContain('NVIDIA NVENC needs driver 610')
    expect(first.find('[data-field="facts"]').text()).toBe(
      'FFmpeg 9.0.2 · 65.5 MiB download · licence GPL-3.0-or-later',
    )
    expect(first.find('details a').exists()).toBe(false)
    const details = first.find('details').element as HTMLDetailsElement
    details.open = true
    details.dispatchEvent(new Event('toggle'))
    await flushPromises()
    expect(first.find('details a').attributes('href')).toContain('github.com/FFmpeg/FFmpeg')
    expect(first.find('details summary').text()).toBe('Source code and archive')
    expect(first.find('[data-field="archive-url"]').attributes('href')).toBe(
      toolBuilds().builds?.[0]?.archive_url,
    )
    expect(first.find('[data-field="archive-sha256"]').text()).toBe(
      '01a9764d0b5364b66cfeb4617557c64321b0e232e172ec73f0a701c5f7694326',
    )
    expect((first.find('input[type="radio"]').element as HTMLInputElement).checked).toBe(true)
  })

  it('downloads the chosen build, then removes the Settings paths that would still win', async () => {
    const { wrapper, server, system } = await mountPicker(systemInfo({ mode: 'desktop' }), {
      ffmpeg: '/opt/ff/ffmpeg',
    })
    fetchEnds(system, 'done')
    await wrapper.find('[data-build="compat"] input[type="radio"]').setValue(true)
    await wrapper.find('[data-action="download"]').trigger('click')
    await flushPromises()
    expect(system.fetchTools).toHaveBeenCalledExactlyOnceWith('compat', { showsOffline: true })
    expect(server.patches).toEqual([[{ op: 'replace', path: '/tools/ffmpeg', value: null }]])
    expect(system.rescanTools).toHaveBeenCalledTimes(1)
  })

  it('keeps the paths when the download fails', async () => {
    const { wrapper, server, system } = await mountPicker(systemInfo({ mode: 'desktop' }), {
      ffmpeg: '/opt/ff/ffmpeg',
    })
    fetchEnds(system, 'failed')
    await wrapper.find('[data-action="download"]').trigger('click')
    await flushPromises()
    expect(server.patches).toEqual([])
    expect(wrapper.find('[data-field="offline"]').exists()).toBe(false)
  })

  it('says that the download server cannot be reached and points to a file or a path', async () => {
    const { wrapper, system } = await mountPicker(systemInfo({ mode: 'desktop' }))
    fetchEnds(system, 'failed', { error_code: 'tools.fetch_offline' })
    await wrapper.find('[data-build="compat"] input[type="radio"]').setValue(true)
    await wrapper.find('[data-action="download"]').trigger('click')
    await flushPromises()
    const offline = wrapper.find('[data-field="offline"]')
    expect(offline.attributes('role')).toBe('alert')
    expect(offline.text()).toContain('The download server cannot be reached')
    expect(offline.text()).toContain('archive file')
    expect(offline.text()).toContain('path')
    // The chosen build's archive, to download on a computer with a connection.
    const compat = toolBuilds().builds?.[1]
    expect(offline.find('[data-field="offline-archive"]').text()).toBe(
      'The archive of Older NVIDIA drivers (compat): ' +
        `${compat?.archive_url} · SHA-256 ${compat?.sha256}`,
    )
    expect(offline.find('[data-field="offline-archive"] a').attributes('href')).toBe(
      compat?.archive_url,
    )
  })

  it('installs an archive file that the file dialog picks, whatever build is chosen', async () => {
    const { wrapper, system } = await mountPicker(systemInfo({ mode: 'web' }))
    vi.spyOn(platform, 'pickFiles').mockResolvedValue(['/media/ffmpeg-n9.0.2-linux64.tar.xz'])
    system.installToolsFile = vi.fn<typeof system.installToolsFile>(async () => ended('done'))
    await wrapper.find('[data-build="compat"] input[type="radio"]').setValue(true)
    await wrapper.find('[data-action="install-file"]').trigger('click')
    await flushPromises()
    expect(platform.pickFiles).toHaveBeenCalledExactlyOnceWith({
      multiple: false,
      filters: ['.xz', '.gz', '.bz2', '.zst', '.zip', '.7z'],
    })
    expect(system.installToolsFile).toHaveBeenCalledExactlyOnceWith(
      '/media/ffmpeg-n9.0.2-linux64.tar.xz',
      { showsFailure: true },
    )
  })

  it('takes the installed build as the one used when discovery finds it', async () => {
    const { wrapper, system } = await mountPicker(systemInfo({ mode: 'web' }))
    installedThenFinds(system, {
      origin: 'bundled',
      bundled: true,
      path: '/srv/reframe/data/tools/ffmpeg/bin/ffmpeg',
      build_id: 'n9.0.2-17-g2a571b6068-20260930',
    })
    await wrapper.find('[data-action="download"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-field="shadowed"]').exists()).toBe(false)
  })

  it('says which ffmpeg is used, and where it comes from, when it is not the installed build', async () => {
    const { wrapper, system } = await mountPicker(systemInfo({ mode: 'web' }))
    installedThenFinds(system, { origin: 'env', path: '/opt/ff/ffmpeg', version: '7.1' })
    await wrapper.find('[data-action="download"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-field="shadowed"]').text()).toBe(
      'The build is installed, but another FFmpeg comes first and is used: /opt/ff/ffmpeg ' +
        '(Environment variable REFRAME_FFMPEG)',
    )
  })
})

describe('a damaged bundled FFmpeg with no Settings path', () => {
  const damaged = {
    ffmpeg: { bundled: true, origin: 'bundled' as const },
    ffprobe: {
      bundled: true,
      origin: 'bundled' as const,
      status: 'missing' as const,
      path: null,
      version: null,
      reason: 'The bundled FFmpeg has no ffprobe: the installation is damaged.',
    },
  }

  it('is downloaded again in web mode, where the data folder holds it', async () => {
    const { wrapper, server, system } = await mountPicker(systemInfo({ mode: 'web' }, damaged))
    fetchEnds(system, 'done')
    await wrapper.find('[data-action="download"]').trigger('click')
    await flushPromises()
    expect(system.fetchTools).toHaveBeenCalledTimes(1)
    expect(server.patches).toEqual([])
  })

  it('is downloaded again before a Settings path is removed in web mode', async () => {
    const { wrapper, server, system } = await mountPicker(
      systemInfo(
        { mode: 'web' },
        {
          ...damaged,
          ffmpeg: { bundled: true, origin: 'settings' as const, path: '/opt/x/ffmpeg' },
        },
      ),
      { ffmpeg: '/opt/x/ffmpeg' },
    )
    fetchEnds(system, 'done')
    await wrapper.find('[data-action="download"]').trigger('click')
    await flushPromises()
    expect(system.fetchTools).toHaveBeenCalledTimes(1)
    expect(server.patches).toEqual([[{ op: 'replace', path: '/tools/ffmpeg', value: null }]])
  })
})
