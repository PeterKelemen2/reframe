import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'

import { deferred } from '@/api/testing/fakes'
import type { JobDraft, JobSettings, QueueJob, Severity, ValidationIssue } from '@/api/types'
import type { ActiveGroup, ChangesQuestion } from '@/composables/useQueueActions'
import type { EditorTarget } from '@/stores/editor'
import { setPhoneLayout } from '@/composables/usePhoneLayout'
import { useQueueStore } from '@/stores/queue'
import { useSourcesStore } from '@/stores/sources'
import { useSystemStore } from '@/stores/system'
import { useUiStore } from '@/stores/ui'

import StatusBar from './StatusBar.vue'
import { mountShell } from './testing'

// Test doubles of the editor and validation stores and of the queue actions.
const editor = reactive({
  job: null as JobSettings | null,
  draft: null as JobDraft | null,
  target: null as EditorTarget | null,
  session: 0,
  applyFix: vi.fn<() => Promise<void>>(),
})
const validation = reactive({
  issues: [] as ValidationIssue[],
  pending: false,
  counts: computed(() => {
    const counts: Record<Severity, number> = { error: 0, warning: 0, info: 0 }
    for (const found of validation.issues) counts[found.severity] += 1
    return counts
  }),
})
const actions = {
  canAdd: ref(false),
  canAddOnly: ref(false),
  canAddAll: ref(false),
  canStart: ref(false),
  busy: ref(false),
  activeGroup: ref<ActiveGroup | null>(null),
  changes: ref<ChangesQuestion | null>(null),
  updating: ref(false),
  addLabel: computed((): string => {
    if (actions.updating.value) return 'Update in queue'
    const group = actions.activeGroup.value
    if (group === null) return 'Add to queue'
    return `Add ${group.count} ${group.episodes ? 'episodes' : 'files'} to queue`
  }),
  queued: ref<number | null>(null),
  queuedLabel: computed((): string => `${actions.queued.value} queued · Open queue`),
  addCurrent: vi.fn<() => Promise<void>>(async () => {}),
  addGroup: vi.fn<() => Promise<void>>(async () => {}),
  dismissChanges: vi.fn<() => void>(() => {
    actions.changes.value = null
  }),
  addOnly: vi.fn<() => Promise<void>>(async () => {}),
  addAll: vi.fn<() => Promise<void>>(async () => {}),
  start: vi.fn<() => Promise<void>>(async () => {}),
}
vi.mock('@/stores/editor', () => ({ useEditorStore: () => editor }))
vi.mock('@/stores/validation', () => ({ useValidationStore: () => validation }))
vi.mock('@/composables/useQueueActions', () => ({ useQueueActions: () => actions }))

const mounted: { unmount(): void }[] = []

beforeEach(() => {
  editor.target = null
  editor.draft = null
  editor.job = {
    schema_version: 1,
    source: { path: '/m/a.mkv' },
    output: { path: '/out/a.mkv' },
  } as JobSettings
  validation.issues = []
  validation.pending = false
  for (const flag of [
    actions.canAdd,
    actions.canAddOnly,
    actions.canAddAll,
    actions.canStart,
    actions.busy,
    actions.updating,
  ]) {
    flag.value = false
  }
  actions.activeGroup.value = null
  actions.changes.value = null
  actions.queued.value = null
  vi.clearAllMocks()
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  setPhoneLayout(false)
  document.body.replaceChildren()
})

async function mountBar() {
  const result = await mountShell(StatusBar)
  mounted.push(result.wrapper)
  return result.wrapper
}

/** `n` open sources. */
function openSources(n: number): void {
  useSourcesStore().entries = Array.from({ length: n }, (_, index) => ({
    id: `s${index}`,
    path: `/m/${index}.mkv`,
  })) as never
}

type Bar = Awaited<ReturnType<typeof mountBar>>

function menuItem(action: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[role="menuitem"][data-action="${action}"]`)
}

function menuLabels(): string[] {
  return [...document.querySelectorAll('[role="menuitem"]')].map(
    (item) => item.textContent?.trim() ?? '',
  )
}

/** Opens the add's menu and picks the item of `action`. */
async function pick(wrapper: Bar, action: string): Promise<void> {
  await wrapper.find('.status-bar__more').trigger('click')
  await flushPromises()
  menuItem(action)?.querySelector<HTMLElement>('[data-pc-section="itemcontent"]')?.click()
  await flushPromises()
}

function guard(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-state="changes"]')
}

function guardButton(action: string): HTMLElement | null {
  return guard()?.querySelector<HTMLElement>(`[data-action="${action}"]`) ?? null
}

function tooltip(): string | null {
  return document.querySelector('.p-tooltip')?.textContent?.trim() ?? null
}

function list(): Element | null {
  return document.querySelector('.validation-summary__list')
}

function job(id: string, state: QueueJob['state']): QueueJob {
  return { id, state } as QueueJob
}

function issue(severity: Severity, message: string, path = 'video.encoder'): ValidationIssue {
  return { severity, code: 'test', path, message }
}

describe('the status bar', () => {
  it("shows the job's output path, or that there is none", async () => {
    const wrapper = await mountBar()
    expect(wrapper.find('[data-field="output-path"]').text()).toBe('/out/a.mkv')
    editor.job = null
    await flushPromises()
    expect(wrapper.find('[data-field="output"]').text()).toContain('No output path yet')
  })

  it("names the job by its parsed name, episode and container, once the file's draft is in", async () => {
    editor.job = {
      schema_version: 1,
      source: { path: '/m/The.Sopranos.S03E02.mkv' },
      output: { path: '/out/a.mkv', container: 'mkv' },
    } as JobSettings
    const wrapper = await mountBar()
    expect(wrapper.find('[data-field="identity"]').text()).toBe('The.Sopranos.S03E02 · MKV')
    editor.draft = {
      job: { source: { path: '/m/The.Sopranos.S03E02.mkv' } },
      naming: {
        fields: { kind: 'episode', name: 'The.Sopranos', separator: '.', season: 3, episode: 2 },
      },
    } as JobDraft
    await flushPromises()
    expect(wrapper.find('[data-field="identity"]').text()).toBe('The Sopranos · S03E02 · MKV')
    editor.job = null
    await flushPromises()
    expect(wrapper.find('[data-field="identity"]').exists()).toBe(false)
  })

  it('sums up the issues by severity, and says when there are none or a check runs', async () => {
    validation.issues = [
      issue('error', 'a'),
      issue('warning', 'b'),
      issue('warning', 'c'),
      issue('info', 'd'),
    ]
    const wrapper = await mountBar()
    const summary = () => wrapper.find('.validation-summary').text().replace(/\s+/g, ' ')
    expect(summary()).toBe('1 error 2 warnings 1 note')
    validation.issues = []
    await flushPromises()
    expect(summary()).toBe('No issues')
    validation.pending = true
    await flushPromises()
    expect(summary()).toBe('Checking…')
  })

  it('on a phone shows the number of each kind of issue, and names it for a screen reader', async () => {
    setPhoneLayout(true)
    validation.issues = [issue('error', 'a'), issue('warning', 'b'), issue('warning', 'c')]
    const wrapper = await mountBar()
    const parts = wrapper.findAll('.validation-summary [data-severity]')
    expect(parts.map((part) => part.find('[aria-hidden="true"]:not(svg)').text())).toEqual([
      '1',
      '2',
    ])
    expect(parts.map((part) => part.find('.validation-summary__text').text())).toEqual([
      '1 error',
      '2 warnings',
    ])
    // The bar at the bottom says it.
    expect(wrapper.find('.connection-status').exists()).toBe(false)
  })

  it('opens the list of issues on a click and closes it when an issue shows its field', async () => {
    validation.issues = [issue('warning', 'The bitrate is high', 'audio[0].bitrate')]
    const wrapper = await mountBar()
    await wrapper.find('.validation-summary').trigger('click')
    await flushPromises()
    expect(list()?.textContent).toContain('The bitrate is high')
    await vi.waitFor(() =>
      expect(wrapper.find('.validation-summary').attributes('aria-expanded')).toBe('true'),
    )

    document.querySelector<HTMLButtonElement>('.rf-issue__reveal')?.click()
    await flushPromises()
    expect(useUiStore().activeTab).toBe('audio')
    await vi.waitFor(() => expect(list()).toBeNull())
  })

  it('takes the focus into the list of issues when it opens: its first control, else the list', async () => {
    validation.issues = [issue('warning', 'The bitrate is high', 'audio[0].bitrate')]
    const wrapper = await mountBar()
    const summary = wrapper.find<HTMLButtonElement>('.validation-summary').element
    summary.focus()
    summary.click()
    await vi.waitFor(() => expect(list()?.contains(document.activeElement)).toBe(true))
    expect(document.activeElement?.classList.contains('rf-issue__reveal')).toBe(true)
    summary.click()
    await vi.waitFor(() => expect(list()).toBeNull())

    validation.issues = []
    await flushPromises()
    summary.click()
    await vi.waitFor(() => expect(document.activeElement).toBe(list()))
  })

  it('keeps the focus on an empty list of issues as Tab goes round, and Escape gives it back', async () => {
    const wrapper = await mountBar()
    const summary = wrapper.find<HTMLButtonElement>('.validation-summary').element
    summary.focus()
    summary.click()
    await vi.waitFor(() => expect(document.activeElement).toBe(list()))
    // Tab from the list reaches the popover's focus guard after it, which sends it round.
    const guards = document.querySelectorAll<HTMLElement>('.p-popover .p-hidden-focusable')
    guards[guards.length - 1]?.focus()
    expect(document.activeElement).toBe(list())
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    await vi.waitFor(() => expect(list()).toBeNull())
    expect(document.activeElement).toBe(summary)
  })

  it('shows the wait of an add on the button that started it', async () => {
    actions.canAdd.value = true
    actions.canAddAll.value = true
    const wrapper = await mountBar()
    openSources(2)
    await flushPromises()
    const busyOf = () =>
      ['add', 'more'].filter(
        (name) => wrapper.find(`.status-bar__${name}`).attributes('aria-busy') === 'true',
      )
    // Ctrl+Enter or the button: the add waits for the job's check.
    actions.busy.value = true
    await flushPromises()
    expect(busyOf()).toEqual(['add'])
    actions.busy.value = false

    const drafts = deferred()
    actions.addAll.mockImplementationOnce(async () => {
      actions.busy.value = true
      await drafts.promise
      actions.busy.value = false
    })
    await pick(wrapper, 'add-all')
    expect(busyOf()).toEqual(['more'])
    drafts.resolve()
    await flushPromises()
    expect(busyOf()).toEqual([])
    // A later Ctrl+Enter waits on Add to queue again.
    actions.busy.value = true
    await flushPromises()
    expect(busyOf()).toEqual(['add'])
  })

  it('publishes its height for the toasts while it is shown', async () => {
    const observed: ResizeObserverCallback[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          observed.push(callback)
        }
        observe(): void {}
        disconnect(): void {}
      },
    )
    try {
      const wrapper = await mountBar()
      const entry = { borderBoxSize: [{ blockSize: 48.4, inlineSize: 900 }] }
      for (const callback of observed) callback([entry] as never, {} as ResizeObserver)
      const root = document.documentElement.style
      expect(root.getPropertyValue('--shell-status-bar-height')).toBe('49px')
      wrapper.unmount()
      mounted.splice(0)
      expect(root.getPropertyValue('--shell-status-bar-height')).toBe('')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('shows a lost connection in words', async () => {
    const wrapper = await mountBar()
    const system = useSystemStore()
    system.connection = 'open'
    await flushPromises()
    expect(wrapper.find('.connection-status').text()).toBe('')
    system.connection = 'reconnecting'
    await flushPromises()
    expect(wrapper.find('.connection-status').text()).toBe('Connection lost, reconnecting…')
    system.connection = 'unauthorized'
    await flushPromises()
    expect(wrapper.find('.connection-status').text()).toBe('Signed out by the server')
  })

  it('sums up the queue', async () => {
    const wrapper = await mountBar()
    expect(wrapper.find('[data-field="queue"]').text()).toBe('Queue: nothing waiting')
    useQueueStore().jobs = [
      job('a', 'running'),
      job('b', 'waiting'),
      job('c', 'waiting'),
      job('d', 'done'),
      job('e', 'paused'),
    ]
    await flushPromises()
    expect(wrapper.find('[data-field="queue"]').text()).toBe(
      'Queue: 1 running · 1 paused · 2 waiting',
    )
  })

  it('enables each queue action when it can run, and runs it', async () => {
    const wrapper = await mountBar()
    openSources(2)
    await flushPromises()
    const enabled = () =>
      ['add', 'more', 'start'].filter(
        (name) => wrapper.find(`.status-bar__${name}`).attributes('disabled') === undefined,
      )
    expect(enabled()).toEqual([])
    actions.canAdd.value = true
    await flushPromises()
    // The menu lists the add too, with its shortcut.
    expect(enabled()).toEqual(['add', 'more'])
    actions.canAdd.value = false
    actions.canAddAll.value = true
    await flushPromises()
    expect(enabled()).toEqual(['more'])
    actions.canAddAll.value = false
    actions.canStart.value = true
    await flushPromises()
    expect(enabled()).toEqual(['start'])

    actions.canAdd.value = true
    actions.canAddAll.value = true
    await flushPromises()
    await wrapper.find('.status-bar__add').trigger('click')
    await pick(wrapper, 'add-all')
    await wrapper.find('.status-bar__start').trigger('click')
    expect(actions.addCurrent).toHaveBeenCalledTimes(1)
    expect(actions.addAll).toHaveBeenCalledTimes(1)
    expect(actions.start).toHaveBeenCalledTimes(1)
  })

  it('names the add after the active group, with the shown file alone in its menu', async () => {
    const wrapper = await mountBar()
    openSources(1)
    actions.canAddOnly.value = true
    await flushPromises()
    const add = () => wrapper.find('.status-bar__add')
    const more = () => wrapper.find('.status-bar__more')
    expect(add().text()).toBe('Add to queue')
    expect(more().exists()).toBe(false)
    expect(add().attributes('aria-keyshortcuts')).toBe('Control+Enter')

    actions.activeGroup.value = { groupId: 'g', count: 12, episodes: true, label: 'E01' }
    openSources(12)
    await flushPromises()
    expect(add().text()).toBe('Add 12 episodes to queue')
    expect(more().attributes('aria-label')).toBe('More ways to add to the queue')
    expect(more().attributes('aria-haspopup')).toBe('menu')
    await more().trigger('click')
    await flushPromises()
    expect(more().attributes('aria-expanded')).toBe('true')
    // Only the season is open: Add all open files would add the same jobs.
    expect(menuLabels()).toEqual(['Add 12 episodes to queue Ctrl+Enter', 'Add only E01 to queue'])
    expect(menuItem('add')?.querySelector('kbd')?.textContent).toBe('Ctrl+Enter')
    expect(menuItem('add')?.getAttribute('aria-keyshortcuts')).toBe('Control+Enter')
    expect(menuItem('add')?.getAttribute('aria-label')).toBe('Add 12 episodes to queue Ctrl+Enter')
    await more().trigger('click')
    await flushPromises()

    actions.activeGroup.value = { groupId: 'g', count: 3, episodes: false, label: null }
    openSources(4)
    actions.canAddOnly.value = false
    actions.canAddAll.value = true
    await flushPromises()
    expect(add().text()).toBe('Add 3 files to queue')
    await more().trigger('click')
    await flushPromises()
    expect(menuLabels()).toEqual([
      'Add 3 files to queue Ctrl+Enter',
      'Add only this file to queue',
      'Add all open files',
    ])
    expect(menuItem('only')?.getAttribute('aria-disabled')).toBe('true')
    await more().trigger('click')
    await flushPromises()

    actions.canAddOnly.value = true
    await flushPromises()
    await pick(wrapper, 'only')
    expect(actions.addOnly).toHaveBeenCalledTimes(1)
    expect(actions.addCurrent).not.toHaveBeenCalled()
    expect(actions.addAll).not.toHaveBeenCalled()
  })

  it('offers a job of its own in the menu while the add changes a job of the queue', async () => {
    const wrapper = await mountBar()
    openSources(1)
    actions.updating.value = true
    actions.canAddOnly.value = true
    await flushPromises()
    expect(wrapper.find('.status-bar__add').text()).toBe('Update in queue')
    await wrapper.find('.status-bar__more').trigger('click')
    await flushPromises()
    expect(menuLabels()).toEqual(['Update in queue Ctrl+Enter', 'Add as a new job'])
    await wrapper.find('.status-bar__more').trigger('click')
    await flushPromises()
    await pick(wrapper, 'add-new')
    expect(actions.addOnly).toHaveBeenCalledTimes(1)
  })

  it('says that the group is queued, and opens the queue, until the add would queue it', async () => {
    const wrapper = await mountShell(StatusBar, { path: '/' })
    mounted.push(wrapper.wrapper)
    const bar = wrapper.wrapper
    const add = () => bar.find('.status-bar__add')
    actions.activeGroup.value = { groupId: 'g', count: 12, episodes: true, label: 'E01' }
    openSources(12)
    actions.canAdd.value = true
    actions.canAddOnly.value = true
    actions.queued.value = 12
    await flushPromises()
    expect(add().text()).toBe('12 queued · Open queue')
    // The other label, unseen and unread, keeps the button's width.
    expect(add().find('[data-other]').attributes('data-other')).toBe('Add 12 episodes to queue')
    expect(add().attributes('data-state')).toBe('queued')
    expect(add().classes()).toContain('p-button-outlined')
    expect(add().attributes('disabled')).toBeUndefined()
    expect(add().attributes('aria-keyshortcuts')).toBeUndefined()
    await bar.find('.status-bar__more').trigger('click')
    await flushPromises()
    // The add would queue nothing: the menu keeps the other ways only.
    expect(menuLabels()).toEqual(['Add only E01 to queue'])
    await bar.find('.status-bar__more').trigger('click')
    await flushPromises()

    ;(add().element as HTMLElement).focus()
    await add().trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(wrapper.router.currentRoute.value.name).toBe('queue'))
    expect(actions.addCurrent).not.toHaveBeenCalled()

    // A change of the settings: the same button adds again, and keeps the focus.
    actions.queued.value = null
    await flushPromises()
    expect(add().text()).toBe('Add 12 episodes to queue')
    expect(add().find('[data-other]').attributes('data-other')).toBe('12 queued · Open queue')
    expect(add().classes()).not.toContain('p-button-outlined')
    expect(document.activeElement).toBe(add().element)
    await add().trigger('click')
    expect(actions.addCurrent).toHaveBeenCalledTimes(1)
  })

  it('shows the wait of an add rather than the queued state', async () => {
    const wrapper = await mountBar()
    actions.activeGroup.value = { groupId: 'g', count: 12, episodes: true, label: 'E01' }
    actions.queued.value = 12
    actions.busy.value = true
    await flushPromises()
    expect(wrapper.find('.status-bar__add').text()).toBe('Add 12 episodes to queue')
  })

  it('offers Add all open files in the menu of a single file while other files are open', async () => {
    const wrapper = await mountBar()
    openSources(2)
    actions.canAddAll.value = true
    await flushPromises()
    expect(wrapper.find('.status-bar__add').text()).toBe('Add to queue')
    await pick(wrapper, 'add-all')
    expect(actions.addAll).toHaveBeenCalledTimes(1)
    expect(actions.addCurrent).not.toHaveBeenCalled()
  })

  it('asks before the group is queued without the open file’s own changes', async () => {
    actions.activeGroup.value = { groupId: 'g', count: 12, episodes: true, label: 'E01' }
    actions.canAdd.value = true
    const wrapper = await mountBar()
    expect(guard()).toBeNull()
    actions.changes.value = { groupId: 'g', label: 'E01' }
    await vi.waitFor(() => expect(guard()).not.toBeNull())
    const question = guard()!
    expect(question.getAttribute('role')).toBe('alertdialog')
    expect(question.querySelector('p')?.textContent?.trim()).toBe(
      "Your changes to E01 are not in the group's settings. The group is queued without them.",
    )
    expect(document.getElementById(question.getAttribute('aria-labelledby')!)).toBe(
      question.querySelector('p'),
    )
    expect(document.activeElement).toBe(guardButton('changes-apply'))

    guardButton('changes-queue')?.click()
    expect(actions.addGroup).toHaveBeenCalledTimes(1)

    actions.changes.value = null
    await vi.waitFor(() => expect(guard()).toBeNull())
    actions.changes.value = { groupId: 'g', label: 'E01' }
    await vi.waitFor(() => expect(guard()).not.toBeNull())
    guardButton('changes-cancel')?.click()
    await vi.waitFor(() => expect(guard()).toBeNull())
    expect(actions.addGroup).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(wrapper.find('.status-bar__add').element)

    actions.changes.value = { groupId: 'g', label: 'E01' }
    await vi.waitFor(() => expect(guard()).not.toBeNull())
    guardButton('changes-apply')?.click()
    await vi.waitFor(() => expect(guard()).toBeNull())
    expect(document.querySelector('[data-dialog="apply-to-group"]')).not.toBeNull()
  })

  it('takes the shortcut’s tooltip away while the question is open', async () => {
    actions.activeGroup.value = { groupId: 'g', count: 12, episodes: true, label: 'E01' }
    actions.canAdd.value = true
    const wrapper = await mountBar()
    const add = wrapper.find('.status-bar__add').element
    const hover = () => {
      add.dispatchEvent(new MouseEvent('mouseleave'))
      add.dispatchEvent(new MouseEvent('mouseenter'))
    }
    hover()
    await vi.waitFor(() => expect(tooltip()).toBe('Shortcut: Ctrl+Enter'))

    actions.changes.value = { groupId: 'g', label: 'E01' }
    await vi.waitFor(() => expect(guard()).not.toBeNull())
    expect(tooltip()).toBeNull()
    hover()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(tooltip()).toBeNull()

    // Escape cancels the question, and the tooltip comes back.
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    await vi.waitFor(() => expect(guard()).toBeNull())
    expect(actions.dismissChanges).toHaveBeenCalled()
    hover()
    await vi.waitFor(() => expect(tooltip()).toBe('Shortcut: Ctrl+Enter'))
  })

  it('drops the question when another file opens', async () => {
    await mountBar()
    actions.changes.value = { groupId: 'g', label: 'E01' }
    await vi.waitFor(() => expect(guard()).not.toBeNull())
    editor.session += 1
    await vi.waitFor(() => expect(guard()).toBeNull())
  })

  // A browser moves the focus of a button that turns disabled to the page.
  it.each([
    ['add', actions.canAdd, actions.addCurrent],
    ['start', actions.canStart, actions.start],
  ] as const)(
    'the %s button keeps the focus while its action makes it unavailable',
    async (name, flag, run) => {
      flag.value = true
      const wrapper = await mountBar()
      run.mockImplementationOnce(async () => {
        flag.value = false
      })
      const button = wrapper.find<HTMLButtonElement>(`.status-bar__${name}`).element
      button.focus()
      button.click()
      await flushPromises()
      expect(run).toHaveBeenCalledTimes(1)
      expect(document.activeElement).toBe(button)
      expect(button.disabled).toBe(false)
      expect(button.getAttribute('aria-disabled')).toBe('true')
      // Unavailable: Enter on it does nothing.
      button.click()
      await flushPromises()
      expect(run).toHaveBeenCalledTimes(1)
      // Once the focus has left, it is disabled for real (out of the tab order).
      button.blur()
      await flushPromises()
      expect(button.disabled).toBe(true)
      flag.value = true
      await flushPromises()
      expect(button.disabled).toBe(false)
      expect(button.hasAttribute('aria-disabled')).toBe(false)
    },
  )
})
