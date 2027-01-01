import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { QueueJob, Schemas, SystemInfo, TaskInfo, ValidationIssue } from '@/api/types'
import { problem, settle } from '@/api/testing/fakes'
import { mountShell } from '@/components/shell/testing'
import { platform } from '@/platform'
import { useQueueStore } from '@/stores/queue'
import { useSettingsStore } from '@/stores/settings'
import { useSystemStore } from '@/stores/system'
import { useTasksStore } from '@/stores/tasks'
import { useToastStore } from '@/stores/toasts'

import BuildManager from './BuildManager.vue'
import { installedBuild, mountSettings, systemInfo, toolBuilds, toolRelease } from './testing'

type Installed = Schemas['InstalledToolBuild']
type Mounted = Awaited<ReturnType<typeof mountManager>>

const PIN = installedBuild()
const NEW = toolRelease('8.1.4', '2026-12-23')
const OLD = toolRelease('7.1.5', '2026-07-31')
const RELEASES = '/api/system/tools/releases'
const INSTALL = 'POST /api/system/tools/install'
const INSTALL_FILE = 'POST /api/system/tools/install-file'

const mounted: VueWrapper[] = []

// jsdom does not lay out, so it has no scrolling.
beforeAll(() => {
  Element.prototype.scrollIntoView ??= () => undefined
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

function release(id: string, extra: Partial<Installed> = {}): Installed {
  return installedBuild({
    id,
    version: id,
    name: null,
    label: null,
    trust: 'release',
    in_use: false,
    selected: false,
    ...extra,
  })
}

/** The tools as discovery finds them in the installed build `id`. */
function toolsOf(id: string | null): Parameters<typeof systemInfo>[1] {
  const found = { build_id: id, bundled: id !== null, origin: 'bundled' as const }
  return { ffmpeg: found, ffprobe: found }
}

async function mountManager(
  options: {
    mode?: 'web' | 'desktop'
    installed?: Installed[]
    inUse?: string | null
    tools?: Parameters<typeof systemInfo>[1]
    path?: string
    info?: Partial<SystemInfo>
    jobs?: Partial<QueueJob>[]
  } = {},
) {
  const { mode = 'web', installed = [PIN], inUse = PIN.id, path = '/settings' } = options
  const info = () => systemInfo({ mode, ...options.info }, options.tools ?? toolsOf(inUse))
  const result = await mountSettings(BuildManager, {
    info: info(),
    path,
    setup: () => {
      useQueueStore().jobs = (options.jobs ?? []) as QueueJob[]
    },
  })
  mounted.push(result.wrapper)
  const { server, wrapper } = result
  server.installed = installed
  server.on('GET /api/system', info)
  server.on(`GET ${RELEASES}`, {
    newest: [NEW],
    older: [OLD],
    fetched_at: '2026-12-24T12:00:00Z',
    problem: null,
  })
  await useSystemStore().loadInstalled()
  await flushPromises()

  let next = 0
  return {
    ...result,
    system: useSystemStore(),
    /** `route` starts a task; the returned function ends it. */
    task(route: string, kind = 'tools_fetch') {
      const id = `task-${++next}`
      server.on(route, () => new Response(JSON.stringify({ task_id: id }), { status: 202 }))
      return async (state: TaskInfo['state'], extra: Partial<TaskInfo> = {}) => {
        const task = { id, kind, state, ...extra } as TaskInfo
        useTasksStore().onTaskDone({ type: 'task.done', task })
        await settle()
        await flushPromises()
      }
    },
    /** What discovery and the installed list say from now on. */
    becomes(id: string, builds: Installed[]) {
      options.tools = toolsOf(id)
      server.installed = builds
    },
    row: (id: string) => wrapper.find(`li[data-build-id="${id}"]`),
    offer: (id: string) => wrapper.find(`[data-available-id="${id}"]`),
    open: async () => {
      await wrapper.find('[data-action="toggle-available"]').trigger('click')
      await flushPromises()
    },
    body: (route: string) =>
      server.requests.findLast((request) => `${request.method} ${request.path}` === route)?.body,
    /** The user goes to another view: Settings, with all that it holds, is gone. */
    leave: () => wrapper.unmount(),
    /** The user is in Settings again: the stores are the same, the components new. */
    async back() {
      const again = await mountShell(BuildManager, { path, pinia: result.pinia })
      mounted.push(again.wrapper)
      return again.wrapper
    },
  }
}

const UNKNOWN = { file_name: 'gyan.zip', size: 90_000_000, sha256: 'cd'.repeat(32) }
const UNKNOWN_FAILURE: Partial<TaskInfo> = {
  error: 'Reframe does not know gyan.zip',
  error_code: 'tools.archive_unknown',
  error_data: UNKNOWN,
}
const toasts = () => useToastStore().items.map(({ summary, detail }) => ({ summary, detail }))
const WHERE = 'See Settings → Tools.'

function refused(code: string, message: string, fixes: ValidationIssue['fixes'] = []): Response {
  const answer = problem(409, code, message)
  const issue = { severity: 'error', code, path: 'tools.build', message, fixes }
  return new Response(
    JSON.stringify({ type: 'about:blank', title: message, status: 409, code, issues: [issue] }),
    { status: 409, headers: answer.headers },
  )
}

const usePath = (id: string) => `POST /api/system/tools/installed/${id}/use`
const removePath = (id: string) => `DELETE /api/system/tools/installed/${id}`

async function click(wrapper: { find: Mounted['wrapper']['find'] }, action: string): Promise<void> {
  const button = wrapper.find(`[data-action="${action}"]`)
  ;(button.element as HTMLElement).focus()
  await button.trigger('click')
  await flushPromises()
}

async function answerDialog(action: string): Promise<void> {
  document.querySelector<HTMLElement>(`[data-action="${action}"]`)!.click()
  await flushPromises()
}

describe('the installed builds', () => {
  it('are read again when the user comes back to the window', async () => {
    const { server, row } = await mountManager({ installed: [PIN, release(OLD.id)] })
    expect(row(OLD.id).exists()).toBe(true)
    // `reframe tools remove` in a terminal.
    server.installed = [PIN]
    window.dispatchEvent(new Event('focus'))
    await vi.waitFor(() => expect(row(OLD.id).exists()).toBe(false))
  })

  it('say what each one is, and offer only what the server would do', async () => {
    const damaged = release('n7.1.5-1-gabc-20260731', { problem: 'ffprobe is missing.' })
    const held = release(NEW.id, { used_by_jobs: ['a', 'b'] })
    const file = release('file-0123456789ab', { trust: 'unknown', version: '9.1-www.gyan.dev' })
    const { row } = await mountManager({ installed: [PIN, held, damaged, file] })
    const actions = (id: string) =>
      row(id)
        .findAll('button')
        .map((button) => button.attributes('aria-label'))

    expect(row(PIN.id).find('[data-field="status"]').text()).toBe('In use')
    expect(row(PIN.id).find('[data-field="facts"]').text()).toBe(
      'Recommended · Sep 30, 2026 · 173.6 MiB',
    )
    expect(actions(PIN.id)).toEqual([])
    expect(row(held.id).find('[data-field="facts"]').text()).toContain(
      'Release, not tested with Reframe · Dec 23, 2026',
    )
    expect(row(held.id).find('[data-field="used-by-jobs"]').text()).toBe(
      '2 running or paused jobs use this build until they end.',
    )
    expect(actions(held.id)).toEqual(['Use FFmpeg 8.1.4'])
    expect(row(damaged.id).find('[data-field="status"]').text()).toBe('Damaged')
    expect(row(damaged.id).find('[data-field="problem"]').text()).toContain('ffprobe is missing.')
    expect(actions(damaged.id)).toEqual(['Remove FFmpeg 7.1.5'])
    expect(row(file.id).find('[data-field="facts"]').text()).toContain('From a file, not checked')
    expect(actions(file.id)).toEqual([
      'Use FFmpeg 9.1-www.gyan.dev',
      'Remove FFmpeg 9.1-www.gyan.dev',
    ])
  })

  it('names two builds of one release apart', async () => {
    const [a, b] = [toolRelease('8.1.4', '2026-12-10'), NEW]
    const { wrapper } = await mountManager({ installed: [PIN, release(a.id), release(b.id)] })
    expect(
      wrapper.findAll('[data-action="use"]').map((button) => button.attributes('aria-label')),
    ).toEqual(['Use FFmpeg 8.1.4 (Dec 10, 2026)', 'Use FFmpeg 8.1.4 (Dec 23, 2026)'])
  })

  it('says that none is installed, or that they could not be read', async () => {
    const { wrapper } = await mountManager({ installed: [], inUse: null })
    expect(wrapper.find('[data-field="none-installed"]').exists()).toBe(true)
  })

  it('tells a chosen build that a path overrides, and does not offer to remove it', async () => {
    const chosen = { ...PIN, in_use: false }
    const { row } = await mountManager({
      installed: [chosen],
      tools: { ffmpeg: { origin: 'settings' }, ffprobe: { origin: 'settings' } },
    })
    expect(row(PIN.id).find('[data-field="status"]').text()).toBe('Chosen, but not used')
    expect(row(PIN.id).find('[data-action="use"]').exists()).toBe(true)
    expect(row(PIN.id).find('[data-action="remove-build"]').exists()).toBe(false)
  })

  it('does not call a build in use when only its ffprobe is', async () => {
    const { row } = await mountManager({
      tools: { ffmpeg: { origin: 'env' }, ffprobe: { origin: 'bundled', build_id: PIN.id } },
    })
    expect(row(PIN.id).find('[data-field="status"]').text()).toBe('Only its ffprobe is used')
  })

  it('offers the version that this release pins for an outdated build', async () => {
    const id = 'n9.0.1-1-gabc-20260801'
    const old = installedBuild({ id, version: id, outdated: true })
    const { row, wrapper, task, body } = await mountManager({ installed: [old], inUse: id })
    expect(row(id).find('[data-field="facts"]').text()).toContain('Recommended, older version')
    expect(row(id).find('[data-field="outdated"]').text()).toContain(
      'This release pins another version of the build default.',
    )
    const end = task(INSTALL)
    await click(row(id), 'download-pinned')
    expect(body(INSTALL)).toEqual({ id: PIN.id, use: true })
    expect(wrapper.findAll('[data-field="progress"]')).toHaveLength(1)
    // The list of the available builds is closed, so the failure shows here.
    await end('failed', { error: 'the disk is full' })
    expect(wrapper.find('[data-field="build-failure"]').text()).toContain(
      'Not installed: the disk is full',
    )
  })

  it('offers no download of a pinned version that is installed already', async () => {
    const id = 'n9.0.1-1-gabc-20260801'
    const old = installedBuild({ id, version: id, outdated: true, in_use: false, selected: false })
    const { row } = await mountManager({ installed: [PIN, old] })
    expect(row(id).find('[data-field="outdated"]').exists()).toBe(false)
  })
})

describe('a switch', () => {
  const builds = [PIN, release(NEW.id)]
  const switched = [
    { ...PIN, in_use: false, selected: false },
    release(NEW.id, { in_use: true, selected: true }),
  ]

  async function switchTo(
    manager: Mounted,
    result: Partial<Schemas['ToolBuildSwitch']> = {},
  ): Promise<void> {
    const end = manager.task(usePath(NEW.id), 'tools_use')
    await click(manager.row(NEW.id), 'use')
    expect(manager.wrapper.find('[data-field="progress"]').exists()).toBe(true)
    manager.becomes(NEW.id, switched)
    await end('done', {
      result: { build: NEW.id, previous: PIN.id, lost_encoders: [], not_saved: null, ...result },
    })
  }

  it('says which build is in use, without a word on encoders when none is lost', async () => {
    const manager = await mountManager({ installed: builds })
    await switchTo(manager)
    const notice = manager.wrapper.find('[data-field="build-notice"]')
    expect(notice.text()).toBe('FFmpeg 8.1.4 is in use.')
    expect(notice.find('[data-action="switch-back"]').exists()).toBe(false)
    expect(manager.row(NEW.id).find('[data-action="use"]').exists()).toBe(false)
    // *Use* has gone with the focus on it.
    expect(document.activeElement).toBe(notice.element)
  })

  it('names the encoders that are lost, and switches back', async () => {
    const manager = await mountManager({ installed: builds })
    await switchTo(manager, { lost_encoders: ['hevc_nvenc'] })
    const notice = manager.wrapper.find('[data-field="build-notice"]')
    expect(notice.find('[data-encoder="hevc_nvenc"]').text()).toContain('hevc_nvenc')
    const back = notice.find('[data-action="switch-back"]')
    expect(back.attributes('aria-label')).toBe('Switch back to FFmpeg 9.0.2')
    manager.task(usePath(PIN.id), 'tools_use')
    await back.trigger('click')
    await flushPromises()
    expect(manager.server.count(usePath(PIN.id))).toBe(1)
  })

  it('offers no way back to a build that is not installed any more', async () => {
    const manager = await mountManager({ installed: builds })
    await switchTo(manager, { lost_encoders: ['hevc_nvenc'], previous: 'n8.0-1-gabc-20260101' })
    expect(manager.wrapper.find('[data-field="lost-encoders"]').exists()).toBe(true)
    expect(manager.wrapper.find('[data-action="switch-back"]').exists()).toBe(false)
  })

  it('says that running jobs keep their build, and why the choice was not saved', async () => {
    const manager = await mountManager({
      installed: builds,
      jobs: [{ id: 'j1', state: 'running' }],
    })
    await switchTo(manager, { not_saved: 'The settings file is newer.' })
    expect(manager.wrapper.find('[data-field="jobs-keep"]').exists()).toBe(true)
    expect(manager.wrapper.find('[data-field="not-saved"]').text()).toContain(
      'The settings file is newer.',
    )
  })

  it('leaves the focus where the user has moved it', async () => {
    const manager = await mountManager({ installed: builds })
    const end = manager.task(usePath(NEW.id), 'tools_use')
    await click(manager.row(NEW.id), 'use')
    const elsewhere = manager.wrapper.find('[data-action="toggle-available"]')
      .element as HTMLElement
    elsewhere.focus()
    manager.becomes(NEW.id, switched)
    await end('done', { result: { build: NEW.id, previous: PIN.id, lost_encoders: [] } })
    expect(manager.wrapper.find('[data-field="build-notice"]').exists()).toBe(true)
    expect(document.activeElement).toBe(elsewhere)
  })

  it('shows why a path refuses it, removes the path and then switches', async () => {
    const manager = await mountManager({ installed: builds })
    const { server, row, system } = manager
    system.rescanTools = vi.fn<() => Promise<void>>(async () => {})
    const fix = {
      label: 'Remove the ffmpeg path',
      patch: [{ op: 'remove' as const, path: '/tools/ffmpeg' }],
      target: 'settings' as const,
    }
    server.on(usePath(NEW.id), () =>
      refused('tools.path_overrides_build', 'A path decides which FFmpeg is used.', [fix]),
    )
    await click(row(NEW.id), 'use')
    expect(row(NEW.id).find('[data-field="refusal"]').text()).toContain('A path decides')
    expect(useToastStore().items).toEqual([])

    const end = manager.task(usePath(NEW.id), 'tools_use')
    await click(row(NEW.id), 'fix')
    expect(server.patches).toEqual([fix.patch])
    expect(system.rescanTools).toHaveBeenCalledTimes(1)
    manager.becomes(NEW.id, switched)
    await end('done', { result: { build: NEW.id, previous: null, lost_encoders: [] } })
    expect(row(NEW.id).find('[data-field="refusal"]').exists()).toBe(false)
    expect(manager.wrapper.find('[data-field="build-notice"]').text()).toContain('is in use')
  })

  it('shows a failed switch at its build', async () => {
    const manager = await mountManager({ installed: builds })
    const end = manager.task(usePath(NEW.id), 'tools_use')
    await click(manager.row(NEW.id), 'use')
    await end('failed', { error: 'it is damaged', error_code: 'tools.build_damaged' })
    expect(manager.row(NEW.id).find('[data-field="refusal"]').text()).toContain('it is damaged')
    expect(useToastStore().items).toEqual([])
  })

  it('is off while the settings are read-only', async () => {
    const manager = await mountManager({
      installed: builds,
      info: { settings_read_only: true },
    })
    await manager.open()
    const disabled = (action: string) =>
      manager.wrapper.find(`[data-action="${action}"]`).attributes('disabled') !== undefined
    expect(disabled('use')).toBe(true)
    expect(disabled('install-and-use')).toBe(true)
    expect(disabled('install-only')).toBe(false)
    expect(disabled('remove-build')).toBe(false)
  })
})

describe('a removal', () => {
  const builds = [PIN, release(NEW.id), release(OLD.id)]

  it('asks first, then puts the focus on the build that takes the place', async () => {
    const { row, server } = await mountManager({ installed: builds })
    server.on(removePath(NEW.id), () => {
      server.installed = [PIN, release(OLD.id)]
      return new Response(null, { status: 204 })
    })
    await click(row(NEW.id), 'remove-build')
    expect(document.querySelector('[data-dialog="remove-build"]')?.textContent).toContain(
      'Remove FFmpeg 8.1.4?',
    )
    expect(server.count(removePath(NEW.id))).toBe(0)
    await answerDialog('confirm-remove')
    await vi.waitFor(() => expect(document.activeElement).toBe(row(OLD.id).element))
    expect(row(NEW.id).exists()).toBe(false)
  })

  it('of the last build puts the focus on the heading', async () => {
    const { row, server, wrapper } = await mountManager({
      installed: [release(NEW.id)],
      inUse: null,
    })
    server.on(removePath(NEW.id), () => {
      server.installed = []
      return new Response(null, { status: 204 })
    })
    await click(row(NEW.id), 'remove-build')
    await answerDialog('confirm-remove')
    await vi.waitFor(() => expect(document.activeElement).toBe(wrapper.find('h3').element))
    expect(wrapper.find('[data-field="none-installed"]').exists()).toBe(true)
  })

  it('does nothing when the user cancels', async () => {
    const { row, server } = await mountManager({ installed: builds })
    await click(row(NEW.id), 'remove-build')
    await answerDialog('cancel-remove')
    expect(server.count(removePath(NEW.id))).toBe(0)
  })

  it.each([
    ['tools.build_busy', 'Close the programs that use it.'],
    ['tools.build_used_by_job', 'A job uses it.'],
  ])('shows why it was refused at the build (%s)', async (code, message) => {
    const { row, server } = await mountManager({ installed: builds })
    server.on(removePath(NEW.id), () => refused(code, message))
    await click(row(NEW.id), 'remove-build')
    await answerDialog('confirm-remove')
    expect(row(NEW.id).find('[data-field="refusal"]').text()).toContain(message)
    expect(useToastStore().items).toEqual([])
  })
})

describe('the available builds', () => {
  it('ask for the list only when they are opened', async () => {
    const { server, open, wrapper, router } = await mountManager()
    expect(server.count(`GET ${RELEASES}`)).toBe(0)
    expect(wrapper.find('[data-available-id]').exists()).toBe(false)
    await open()
    expect(server.count(`GET ${RELEASES}`)).toBe(1)
    expect(server.requests.at(-1)?.search).toBe('?refresh=false')
    await click(wrapper, 'refresh-releases')
    expect(server.requests.at(-1)?.search).toBe('?refresh=true')
    expect(router.currentRoute.value.hash).toBe('')
  })

  it('open by the hash, also on a page that is open already and twice in a row', async () => {
    const { server, wrapper, router } = await mountManager({ path: '/settings#tools' })
    const toggle = wrapper.find('[data-action="toggle-available"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    const follow = async () => {
      await router.push({ hash: '#tools-available' })
      await flushPromises()
      expect(toggle.attributes('aria-expanded')).toBe('true')
      expect(document.activeElement).toBe(toggle.element)
      expect(router.currentRoute.value.hash).toBe('')
      expect(server.count(`GET ${RELEASES}`)).toBe(1)
    }
    await follow()
    ;(document.activeElement as HTMLElement).blur()
    await follow()
  })

  it('open once by a page that loads with the hash, which then has it no more', async () => {
    const { wrapper, router, server } = await mountManager({ path: '/settings#tools-available' })
    expect(wrapper.find('[data-action="toggle-available"]').attributes('aria-expanded')).toBe(
      'true',
    )
    // A reload or a restored tab must not ask GitHub again without a click.
    expect(router.currentRoute.value.fullPath).toBe('/settings')
    expect(server.count(`GET ${RELEASES}`)).toBe(1)
  })

  it('can be installed again when the installed one is damaged', async () => {
    const damaged = release(NEW.id, { problem: 'ffprobe is missing.' })
    const { open, offer } = await mountManager({ installed: [PIN, damaged] })
    await open()
    expect(offer(NEW.id).find('[data-action="install-and-use"]').exists()).toBe(true)
  })

  it('list the offered builds, the newest releases, and the older ones folded', async () => {
    const { server, open, wrapper, offer } = await mountManager()
    const note = { text: 'NVENC needs 570.', nvenc_tested_driver: '580.159' }
    server.on(`GET ${RELEASES}`, {
      newest: [{ ...NEW, notes: [note] }],
      older: [OLD],
      fetched_at: '2026-12-24T12:00:00Z',
      problem: null,
    })
    await open()
    const ids = () =>
      wrapper.findAll('[data-available-id]').map((item) => item.attributes('data-available-id'))
    const pins = toolBuilds().builds!.map((build) => build.version)
    expect(ids()).toEqual([...pins, NEW.id])
    expect(offer(PIN.id).attributes('data-state')).toBe('used')
    expect(offer(PIN.id).find('[data-action="install-and-use"]').exists()).toBe(false)
    expect(offer(NEW.id).find('[data-field="facts"]').text()).toBe(
      'Dec 23, 2026 · 66.8 MiB download · licence GPL-3.0-or-later',
    )
    expect(offer(NEW.id).find('[data-field="notes"]').text()).toBe(
      'NVENC needs 570. NVENC worked with driver 580.159.',
    )
    const older = wrapper.find('details[data-group="older"]')
    expect(older.find('summary').text()).toBe('Older builds (1)')
    ;(older.element as HTMLDetailsElement).open = true
    older.element.dispatchEvent(new Event('toggle'))
    await flushPromises()
    expect(ids()).toEqual([...pins, NEW.id, OLD.id])
  })

  it.each([
    ['2026-12-20T12:00:00Z', [NEW], 'This one is from Dec 20, 2026'],
    [null, [], 'There is no list of the other releases.'],
  ])('say why the list is old or missing (%s)', async (fetched_at, newest, text) => {
    const { server, open, wrapper, offer } = await mountManager()
    server.on(`GET ${RELEASES}`, {
      newest,
      older: [],
      fetched_at,
      problem: {
        severity: 'warning',
        code: 'tools.list_rate_limited',
        path: '',
        message: 'GitHub accepts no more requests until 12:59 UTC.',
        fixes: [],
      },
    })
    await open()
    const shown = wrapper.find('[data-field="list-problem"]').text()
    expect(shown).toContain(text)
    expect(shown).toContain('until 12:59 UTC')
    expect(offer(NEW.id).exists()).toBe(newest.length > 0)
    const compat = toolBuilds().builds![1]!.version
    expect(offer(compat).find('[data-action="install-and-use"]').exists()).toBe(true)
  })

  it('install a release and use it', async () => {
    const manager = await mountManager()
    const { open, offer, wrapper, task, body } = manager
    await open()
    const end = task(INSTALL)
    const button = offer(NEW.id).find('[data-action="install-and-use"]')
    expect(button.attributes('aria-label')).toBe('Install and use FFmpeg 8.1.4')
    await click(offer(NEW.id), 'install-and-use')
    expect(body(INSTALL)).toEqual({ id: NEW.id, use: true })
    expect(wrapper.findAll('[data-field="progress"]')).toHaveLength(1)
    expect(offer(NEW.id).find('[data-field="progress"]').exists()).toBe(true)

    manager.becomes(NEW.id, [{ ...PIN, in_use: false }, release(NEW.id, { in_use: true })])
    await end('done', {
      result: {
        id: NEW.id,
        version: NEW.id,
        switch: { build: NEW.id, previous: PIN.id, lost_encoders: ['av1_nvenc'] },
        not_used: null,
      },
    })
    expect(offer(NEW.id).attributes('data-state')).toBe('used')
    const notice = wrapper.find('[data-field="build-notice"]')
    expect(notice.text()).toContain('FFmpeg 8.1.4 is in use.')
    expect(notice.find('[data-encoder="av1_nvenc"]').exists()).toBe(true)
    expect(document.activeElement).toBe(notice.element)
  })

  it('install only, and leave the paths of Settings alone', async () => {
    const manager = await mountManager()
    const settings = useSettingsStore()
    if (settings.settings?.tools) settings.settings.tools.ffmpeg = '/opt/ffmpeg'
    await manager.open()
    const end = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-only')
    expect(manager.body(INSTALL)).toEqual({ id: NEW.id, use: false })
    manager.becomes(PIN.id, [PIN, release(NEW.id)])
    await end('done', { result: { id: NEW.id, version: NEW.id, switch: null, not_used: null } })
    expect(manager.server.patches).toEqual([])
    expect(manager.wrapper.find('[data-field="build-notice"]').text()).toBe(
      'FFmpeg 8.1.4 is installed.',
    )
    expect(manager.offer(NEW.id).attributes('data-state')).toBe('installed')
  })

  it('say why an installed build is not used', async () => {
    const env = { origin: 'env' as const, path: '/opt/ffmpeg' }
    const manager = await mountManager({ tools: { ffmpeg: env, ffprobe: env }, installed: [] })
    await manager.open()
    const end = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-and-use')
    const not_used = 'REFRAME_FFMPEG decides which FFmpeg is used.'
    manager.server.installed = [release(NEW.id, { selected: true })]
    await end('done', { result: { id: NEW.id, version: NEW.id, switch: null, not_used } })
    const notice = manager.wrapper.find('[data-field="build-notice"]')
    expect(notice.text()).toContain('is installed and chosen, but not used.')
    expect(notice.find('[data-field="not-used"]').text()).toBe(not_used)
  })

  it.each([
    'tools.checksum_mismatch',
    'tools.checksum_missing',
    'tools.host_refused',
    'tools.release_unknown',
    'tools.list_rate_limited',
    'tools.build_used_by_job',
  ])('show a failed install at its build, with the focus kept (%s)', async (error_code) => {
    const { open, offer, task } = await mountManager()
    await open()
    const end = task(INSTALL)
    await click(offer(NEW.id), 'install-and-use')
    await end('failed', { error: 'the reason', error_code })
    expect(offer(NEW.id).find('[data-field="failure"]').text()).toBe('Not installed: the reason')
    expect(document.activeElement).toBe(
      offer(NEW.id).find('[data-action="install-and-use"]').element,
    )
    expect(useToastStore().items).toEqual([])
  })

  it('name the archive when the download server cannot be reached', async () => {
    const { open, offer, task } = await mountManager()
    await open()
    const end = task(INSTALL)
    await click(offer(NEW.id), 'install-only')
    await end('failed', { error: 'offline', error_code: 'tools.fetch_offline' })
    const offline = offer(NEW.id).find('[data-field="offline"]')
    expect(offline.text()).toContain('The download server cannot be reached.')
    expect(offline.text()).toContain(NEW.archive_url)
    expect(offline.text()).toContain(NEW.sha256!)
  })

  it('can be cancelled, and then nothing has changed', async () => {
    const { open, offer, wrapper, task, server } = await mountManager()
    server.on('POST /api/tasks/task-1/cancel', { cancelled: true })
    await open()
    const end = task(INSTALL)
    await click(offer(NEW.id), 'install-and-use')
    useTasksStore().tasks = {
      'task-1': { id: 'task-1', kind: 'tools_fetch', state: 'running', progress: 12 } as TaskInfo,
    }
    await flushPromises()
    await click(wrapper, 'cancel-install')
    await click(wrapper, 'cancel-install')
    expect(server.count('POST /api/tasks/task-1/cancel')).toBe(1)
    expect(wrapper.find('[data-field="progress"]').text()).toContain('Cancelling…')
    await end('cancelled')
    expect(wrapper.find('[data-field="progress"]').exists()).toBe(false)
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.find('[data-field="build-notice"]').exists()).toBe(false)
    expect(offer(NEW.id).attributes('data-state')).toBe('available')
    expect(document.activeElement).not.toBe(document.body)
  })

  it('cancelled when the build is in its place already, says that it is in use', async () => {
    const manager = await mountManager()
    await manager.open()
    const end = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-and-use')
    manager.becomes(NEW.id, [{ ...PIN, in_use: false }, release(NEW.id, { in_use: true })])
    await end('cancelled')
    expect(manager.wrapper.find('[data-field="build-notice"]').text()).toContain(
      'FFmpeg 8.1.4 is in use.',
    )
  })

  it('wait for an install of another front end, and show its progress', async () => {
    const { open, wrapper, offer } = await mountManager()
    await open()
    useTasksStore().tasks = {
      other: {
        id: 'other',
        kind: 'tools_fetch',
        state: 'running',
        progress: 30,
        message: 'Downloading x',
      } as TaskInfo,
    }
    await flushPromises()
    expect(wrapper.find('[data-field="progress"]').text()).toContain('Downloading x')
    for (const action of ['install-and-use', 'install-only']) {
      const button = offer(NEW.id).find(`[data-action="${action}"]`)
      expect(button.attributes('disabled')).toBeDefined()
    }
    expect(wrapper.find('[data-action="install-file"]').attributes('disabled')).toBeDefined()
  })
})

async function choose(manager: Mounted, path = '/media/gyan.zip') {
  vi.spyOn(platform, 'pickFiles').mockResolvedValue([path])
  const end = manager.task(INSTALL_FILE)
  await click(manager.wrapper, 'install-file')
  return end
}

describe('Install from file', () => {
  const archive = UNKNOWN
  const unknown = UNKNOWN_FAILURE

  it('asks in the desktop app about an unknown archive, and installs that file only', async () => {
    const manager = await mountManager({ mode: 'desktop' })
    const end = await choose(manager)
    expect(manager.body(INSTALL_FILE)).toEqual({
      path: '/media/gyan.zip',
      use: true,
      allow_unknown: false,
    })
    await end('failed', unknown)
    const dialog = document.querySelector('[data-dialog="unknown-archive"]')!
    expect(dialog.querySelector('[data-field="archive-name"]')?.textContent).toBe('gyan.zip')
    expect(dialog.querySelector('[data-field="archive-sha256"]')?.textContent).toBe(archive.sha256)
    expect(dialog.querySelector('[data-field="not-checked"]')?.textContent).toContain(
      'has not checked who made it',
    )
    expect(dialog.textContent).toContain(
      "If it is one of BtbN's releases, open Available FFmpeg builds first, then install the file again.",
    )
    expect(manager.server.count(INSTALL_FILE)).toBe(1)

    const endAgain = manager.task(INSTALL_FILE)
    await answerDialog('install-unknown')
    expect(manager.body(INSTALL_FILE)).toEqual({
      path: '/media/gyan.zip',
      use: true,
      allow_unknown: true,
      sha256: archive.sha256,
    })
    const id = 'file-cdcdcdcdcdcd'
    manager.becomes(id, [release(id, { version: '9.1-www.gyan.dev', trust: 'unknown' })])
    await endAgain('done', { result: { id, version: '9.1-www.gyan.dev', switch: null } })
    expect(manager.wrapper.find('[data-field="build-notice"]').text()).toBe(
      'FFmpeg 9.1-www.gyan.dev is in use.',
    )
  })

  it('installs nothing when the user cancels', async () => {
    const manager = await mountManager({ mode: 'desktop' })
    const end = await choose(manager)
    await end('failed', unknown)
    await answerDialog('cancel-unknown')
    expect(manager.server.count(INSTALL_FILE)).toBe(1)
  })

  it('never asks in the web app, and says what to do on the server', async () => {
    const manager = await mountManager({ mode: 'web' })
    const end = await choose(manager)
    await end('failed', unknown)
    expect(document.querySelector('[data-dialog="unknown-archive"]')).toBeNull()
    const text = manager.wrapper.find('[data-field="unknown-archive"]').text()
    expect(text).toContain('Reframe does not know gyan.zip.')
    expect(text).toContain('reframe tools install --file ARCHIVE --allow-unknown')
    expect(text).toContain('REFRAME_FFMPEG')
    expect(text).toContain(
      "If it is one of BtbN's releases, open Available FFmpeg builds first, then install the file again.",
    )
    expect(manager.server.count(INSTALL_FILE)).toBe(1)
  })

  it.each([
    ['web', 'tools.archive_7z', 'On the server, unpack it, set REFRAME_FFMPEG'],
    ['web', 'tools.archive_ambiguous', 'has more than one FFmpeg in it. On the server'],
    ['web', 'tools.archive_too_old', 'Not installed: words of the server'],
    ['desktop', 'tools.archive_7z', 'Not installed: words of the server'],
    ['desktop', 'tools.archive_wrong_system', 'Not installed: words of the server'],
  ] as const)('says why it was refused (%s, %s)', async (mode, error_code, text) => {
    const manager = await mountManager({ mode })
    const end = await choose(manager, '/media/ffmpeg.7z')
    await end('failed', { error: 'words of the server', error_code })
    expect(manager.wrapper.find('[data-field="file-failure"]').text()).toContain(text)
    expect(useToastStore().items).toEqual([])
  })
})

/** The encoder snapshot of an FFmpeg: the state of each encoder by its id. */
function detected(states: Record<string, Schemas['EncoderStatus']['state']>) {
  const encoders = Object.fromEntries(
    Object.entries(states).map(([id, state]) => [id, { id, state }]),
  )
  return { encoders, detecting: false } as unknown as Schemas['CapabilitySnapshot']
}

describe('an install that removes a path of Settings', () => {
  /**
   * The user's own FFmpeg is used: the server chooses the new build but finds the path first, so
   * it names no encoders. `found`: the installed build that the path is in.
   */
  async function overridden(found: string | null = null) {
    const own = { build_id: found, origin: 'settings' as const, path: '/opt/ffmpeg/bin/ffmpeg' }
    const manager = await mountManager({
      mode: 'desktop',
      tools: { ffmpeg: own, ffprobe: { ...own, next_to_ffmpeg: true } },
      installed: [release(PIN.id, { trust: 'pinned', label: 'Recommended' })],
    })
    const { server, system } = manager
    useSettingsStore().settings!.tools!.ffmpeg = own.path
    server.document.tools!.ffmpeg = own.path
    system.capabilities = detected({
      libx265: 'available',
      libsvtav1: 'available',
      libaom: 'available',
      hevc_nvenc: 'available',
      av1_nvenc: 'unavailable',
    })
    const after = detected({
      libx265: 'available',
      libsvtav1: 'unavailable',
      // Not checked: nothing is known about it.
      libaom: 'unknown',
      hevc_nvenc: 'error',
      av1_nvenc: 'unavailable',
    })
    server.on('GET /api/system/encoders', after)
    server.on('POST /api/system/tools/rescan', () => systemInfo({}, toolsOf(NEW.id)).tools)
    /** What the server has after the install, before the path goes. */
    const chosen = () => {
      server.installed = [release(NEW.id, { selected: true }), server.installed.at(-1)!]
    }
    server.refuse = () => {
      manager.becomes(NEW.id, [release(NEW.id, { in_use: true, selected: true }), PIN])
      return undefined
    }
    return { manager, chosen }
  }

  const installed = {
    result: { id: NEW.id, version: NEW.id, switch: null, not_used: 'A path decides.' },
  }

  async function check(manager: Awaited<ReturnType<typeof overridden>>['manager']) {
    const notice = manager.wrapper.find('[data-field="build-notice"]')
    expect(notice.text()).toContain('is in use.')
    expect(
      notice.findAll('[data-field="lost-encoders"] li').map((li) => li.attributes('data-encoder')),
    ).toEqual(['libsvtav1', 'hevc_nvenc'])
    expect(manager.row(NEW.id).find('[data-field="status"]').text()).toBe('In use')
    expect(manager.row(NEW.id).find('[data-action="use"]').exists()).toBe(false)
    return notice
  }

  it('shows the new build in use and names the encoders that are lost', async () => {
    const { manager, chosen } = await overridden()
    await manager.open()
    const end = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-and-use')
    chosen()
    const scanned = manager.task('POST /api/system/encoders/rescan', 'encoders_rescan')
    await end('done', installed)
    // The encoders take a while: the progress is where the user asked for the install.
    expect(manager.wrapper.findAll('[data-field="progress"]')).toHaveLength(1)
    expect(manager.offer(NEW.id).find('[data-field="progress"]').exists()).toBe(true)
    await scanned('done')
    const notice = await check(manager)
    // The path was no build: there is nothing to go back to.
    expect(notice.find('[data-action="switch-back"]').exists()).toBe(false)
    expect(document.activeElement).toBe(notice.element)
  })

  it('goes back to the build that the path was in', async () => {
    const { manager, chosen } = await overridden(PIN.id)
    await manager.open()
    const end = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-and-use')
    chosen()
    const scanned = manager.task('POST /api/system/encoders/rescan', 'encoders_rescan')
    await end('done', installed)
    await scanned('done')
    const notice = await check(manager)
    expect(notice.find('[data-action="switch-back"]').attributes('aria-label')).toBe(
      'Switch back to FFmpeg 9.0.2',
    )
  })

  it('does the same after Install from file', async () => {
    const { manager, chosen } = await overridden()
    const end = await choose(manager)
    chosen()
    const scanned = manager.task('POST /api/system/encoders/rescan', 'encoders_rescan')
    await end('done', installed)
    await scanned('done')
    expect((await check(manager)).find('[data-action="switch-back"]').exists()).toBe(false)
  })
})

describe('what an install came to, after a look at another view', () => {
  it('says where to look, and shows the failed install on return', async () => {
    const manager = await mountManager()
    await manager.open()
    const end = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-and-use')
    manager.leave()
    await end('failed', { error: 'the reason', error_code: 'tools.checksum_mismatch' })
    expect(toasts()).toEqual([{ summary: 'FFmpeg was not installed', detail: WHERE }])
    const again = await manager.back()
    expect(again.find('[data-field="build-failure"]').text()).toContain('Not installed: the reason')
  })

  it('keeps the refusal of an unknown archive in a browser', async () => {
    const manager = await mountManager({ mode: 'web' })
    const end = await choose(manager)
    manager.leave()
    await end('failed', UNKNOWN_FAILURE)
    expect(toasts()).toEqual([{ summary: 'FFmpeg was not installed', detail: WHERE }])
    const again = await manager.back()
    expect(again.find('[data-field="unknown-archive"]').text()).toContain(
      'Reframe does not know gyan.zip.',
    )
  })

  it('asks the question on return, with the SHA-256 that it shows', async () => {
    const manager = await mountManager({ mode: 'desktop' })
    const end = await choose(manager)
    manager.leave()
    await end('failed', UNKNOWN_FAILURE)
    expect(document.querySelector('[data-dialog="unknown-archive"]')).toBeNull()
    expect(toasts()).toEqual([
      { summary: 'An FFmpeg archive is waiting for your answer', detail: WHERE },
    ])
    await manager.back()
    const dialog = document.querySelector('[data-dialog="unknown-archive"]')!
    expect(dialog.querySelector('[data-field="archive-sha256"]')?.textContent).toBe(UNKNOWN.sha256)
    manager.task(INSTALL_FILE)
    await answerDialog('install-unknown')
    expect(manager.body(INSTALL_FILE)).toEqual({
      path: '/media/gyan.zip',
      use: true,
      allow_unknown: true,
      sha256: UNKNOWN.sha256,
    })
  })

  it('drops a cancelled question', async () => {
    const manager = await mountManager({ mode: 'desktop' })
    const end = await choose(manager)
    await end('failed', UNKNOWN_FAILURE)
    await answerDialog('cancel-unknown')
    manager.leave()
    document.body.replaceChildren()
    await manager.back()
    expect(document.querySelector('[data-dialog="unknown-archive"]')).toBeNull()
    expect(toasts()).toEqual([])
  })

  it('drops an old failure when something else is installed', async () => {
    const manager = await mountManager()
    await manager.open()
    const failed = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-and-use')
    await failed('failed', { error: 'the reason', error_code: 'tools.checksum_mismatch' })
    manager.task(INSTALL_FILE)
    vi.spyOn(platform, 'pickFiles').mockResolvedValue(['/media/gyan.zip'])
    await click(manager.wrapper, 'install-file')
    expect(manager.offer(NEW.id).find('[data-field="failure"]').exists()).toBe(false)
    manager.leave()
    const again = await manager.back()
    expect(again.find('[data-field="build-failure"]').exists()).toBe(false)
  })

  it('keeps the refusal of a switch', async () => {
    const manager = await mountManager({ installed: [PIN, release(NEW.id)] })
    const end = manager.task(usePath(NEW.id), 'tools_use')
    await click(manager.row(NEW.id), 'use')
    manager.leave()
    await end('failed', { error: 'it is damaged', error_code: 'tools.build_damaged' })
    expect(toasts()).toEqual([{ summary: 'The FFmpeg build was not changed', detail: WHERE }])
    const again = await manager.back()
    expect(again.find('[data-field="refusal"]').text()).toContain('it is damaged')
  })

  it('shows the notice of an archive that was installed meanwhile', async () => {
    const manager = await mountManager()
    const end = await choose(manager)
    manager.leave()
    manager.becomes(NEW.id, [{ ...PIN, in_use: false }, release(NEW.id, { in_use: true })])
    await end('done', { result: { id: NEW.id, version: NEW.id, switch: null, not_used: null } })
    expect(toasts()).toEqual([])
    const again = await manager.back()
    expect(again.find('[data-field="build-notice"]').text()).toContain('is in use.')
  })
})

describe('the notice after a later change', () => {
  const builds = [PIN, release(NEW.id)]

  /** The notice of a switch to the new build, which is in use. */
  async function switched() {
    const manager = await mountManager({ installed: builds })
    const end = manager.task(usePath(NEW.id), 'tools_use')
    await click(manager.row(NEW.id), 'use')
    manager.becomes(NEW.id, [{ ...PIN, in_use: false }, release(NEW.id, { in_use: true })])
    await end('done', { result: { build: NEW.id, previous: PIN.id, lost_encoders: [] } })
    expect(manager.wrapper.find('[data-field="build-notice"]').exists()).toBe(true)
    return manager
  }

  const shown = (manager: Awaited<ReturnType<typeof switched>>) =>
    manager.wrapper.find('[data-field="build-notice"]').exists()

  it('goes with its build when that is removed', async () => {
    const manager = await mountManager()
    const end = manager.task(INSTALL)
    await manager.open()
    await click(manager.offer(NEW.id), 'install-only')
    manager.server.installed = [PIN, release(NEW.id)]
    await end('done', { result: { id: NEW.id, version: NEW.id, switch: null, not_used: null } })
    expect(shown(manager)).toBe(true)
    manager.server.on(removePath(NEW.id), () => {
      manager.server.installed = [PIN]
      return new Response(null, { status: 204 })
    })
    await click(manager.row(NEW.id), 'remove-build')
    await answerDialog('confirm-remove')
    expect(shown(manager)).toBe(false)
  })

  it.each([
    ['another build is in use', PIN.id, builds],
    ['the path of another client decides', null, builds],
    ['its build is damaged', NEW.id, [PIN, release(NEW.id, { problem: 'ffprobe is missing.' })]],
    ['its build is gone', NEW.id, [PIN]],
  ])('goes when %s', async (_, inUse, installed) => {
    const manager = await switched()
    manager.becomes(inUse as string, installed)
    manager.system.info = systemInfo({}, toolsOf(inUse as string | null))
    await manager.system.loadInstalled()
    await flushPromises()
    expect(shown(manager)).toBe(false)
  })

  it('that says "not used" goes when the build is used', async () => {
    const env = { origin: 'settings' as const, path: '/opt/ffmpeg' }
    const manager = await mountManager({ tools: { ffmpeg: env, ffprobe: env }, installed: [] })
    await manager.open()
    const end = manager.task(INSTALL)
    await click(manager.offer(NEW.id), 'install-and-use')
    manager.server.installed = [release(NEW.id, { selected: true })]
    await end('done', {
      result: { id: NEW.id, version: NEW.id, switch: null, not_used: 'A path decides.' },
    })
    expect(shown(manager)).toBe(true)
    manager.system.info = systemInfo({}, toolsOf(NEW.id))
    await flushPromises()
    expect(shown(manager)).toBe(false)
  })
})

describe('a build that another client has changed', () => {
  it('puts the focus on the heading when Use finds it gone', async () => {
    const manager = await mountManager({ installed: [PIN, release(NEW.id)] })
    manager.server.on(usePath(NEW.id), () => {
      manager.server.installed = [PIN]
      return refused('tools.build_not_installed', 'It is not installed.')
    })
    await click(manager.row(NEW.id), 'use')
    expect(manager.row(NEW.id).exists()).toBe(false)
    expect(document.activeElement).toBe(manager.wrapper.find('h3').element)
  })

  it('says that a path set elsewhere decides which FFmpeg is used', async () => {
    const own = { build_id: null, origin: 'settings' as const, path: '/opt/ffmpeg' }
    const { wrapper } = await mountManager({
      tools: { ffmpeg: own, ffprobe: { ...own, next_to_ffmpeg: true } },
    })
    expect(wrapper.find('[data-field="override-note"]').text()).toBe(
      'The path override of ffmpeg decides which FFmpeg is used. See Programs in use.',
    )
  })
})
