import { flushPromises } from '@vue/test-utils'
import { getActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'

import type { SourceEntry, SystemInfo } from '@/api/types'
import type * as Registry from '@/components/editor/tabs/registry'
import type { EditorTabId } from '@/components/editor/tabs/registry'
import { FIRST_RUN_KEY } from '@/components/shell/firstRun'
import { focusWorkspace } from '@/components/shell/focus'
import { sampleJob } from '@/editor/testing/samples'
import { mountShell } from '@/components/shell/testing'
import { setPhoneLayout } from '@/composables/usePhoneLayout'
import { platform } from '@/platform'
import { useSystemStore } from '@/stores/system'
import { useUiStore } from '@/stores/ui'

import WorkspaceView from './WorkspaceView.vue'

const entries = ref<SourceEntry[]>([])
const activeId = ref<string | null>(null)
const sources = reactive({
  entries,
  activeId,
  active: computed(() => entries.value.find((entry) => entry.id === activeId.value) ?? null),
  probing: [],
  grouping: null,
  pick: vi.fn<() => Promise<void>>(async () => {}),
})
const editor = reactive({
  job: null,
  target: null,
  range: { kind: 'full' },
  draft: null as unknown,
  resolution: null as unknown,
  scopeQuestion: null,
})
const validation = reactive({
  issues: [],
  pending: false,
  counts: { error: 0, warning: 0, info: 0 },
  addLocal: () => {},
  hideReported: () => {},
  issuesFor: () => [],
})
const useValidation = vi.fn<() => void>()
const actions = {
  canAdd: ref(false),
  canAddOnly: ref(false),
  canAddAll: ref(false),
  canStart: ref(false),
  activeGroup: ref(null),
  changes: ref(null),
  busy: ref(false),
  updating: ref(false),
  addLabel: ref('Add to queue'),
  queued: ref(null),
  queuedLabel: ref('1 queued · Open queue'),
  dismissChanges: vi.fn<() => void>(),
  addCurrent: vi.fn<() => Promise<void>>(),
  addAll: vi.fn<() => Promise<void>>(),
  start: vi.fn<() => Promise<void>>(),
}
// The tabs' own content needs the real editor; these tests are about the frame around it.
vi.mock('@/components/editor/tabs/registry', async (importOriginal) => {
  const actual = await importOriginal<typeof Registry>()
  const blank = { render: () => null }
  return {
    ...actual,
    EDITOR_TABS: actual.EDITOR_TABS.map((tab) =>
      Object.assign({}, tab, { component: async () => blank }),
    ),
  }
})
vi.mock('@/stores/sources', () => ({ useSourcesStore: () => sources }))
vi.mock('@/stores/editor', () => ({ useEditorStore: () => editor }))
vi.mock('@/stores/validation', () => ({ useValidationStore: () => validation }))
vi.mock('@/composables/useValidation', () => ({ useValidation: () => useValidation() }))
vi.mock('@/composables/useQueueActions', () => ({ useQueueActions: () => actions }))

const mounted: { unmount(): void }[] = []

beforeEach(() => {
  sources.entries = []
  sources.activeId = null
  editor.job = null
  editor.range = { kind: 'full' }
  editor.target = null
  editor.draft = null
  editor.resolution = null
  vi.clearAllMocks()
  localStorage.clear()
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  Object.assign(platform, { kind: 'web' })
  setPhoneLayout(false)
})

function bundledTool(name: string) {
  return { name, status: 'found', origin: 'bundled', path: `/app/${name}` }
}

/** Every tool found, bundled with the desktop app. */
function working(): SystemInfo {
  return {
    mode: 'desktop',
    tools: {
      ffmpeg: bundledTool('ffmpeg'),
      ffprobe: bundledTool('ffprobe'),
    },
  } as SystemInfo
}

async function mountWorkspace(setup?: () => void) {
  const result = await mountShell(WorkspaceView, { setup })
  mounted.push(result.wrapper)
  return result.wrapper
}

function openSource(): void {
  sources.entries = [
    {
      id: 's1',
      path: '/media/Show/Show - S01E02.mkv',
      source: { container: { duration: 3725.4 } } as SourceEntry['source'],
    },
  ]
  sources.activeId = 's1'
}

describe('the workspace', () => {
  it('shows sources, tabs and preview with the source header and the status bar, and validates the job', async () => {
    const wrapper = await mountWorkspace(openSource)
    expect(wrapper.find('[data-field="title"]').text()).toBe('Show - S01E02.mkv')
    expect(wrapper.find('[data-field="duration"]').text()).toBe('1:02:05')
    expect(wrapper.find('.sources-panel').exists()).toBe(true)
    expect(wrapper.findAll('[role="tab"]').map((tab) => tab.text())).toEqual([
      'Summary',
      'Dimensions',
      'Filters',
      'Video',
      'Audio',
      'Subtitles',
      'Chapters',
      'Tags',
    ])
    expect(wrapper.find('.preview-panel').exists()).toBe(true)
    expect(wrapper.find('.status-bar').exists()).toBe(true)
    expect(useValidation).toHaveBeenCalledTimes(1)
  })

  it('names a parsed episode by its show, code and title, with the file name as the tooltip', async () => {
    const wrapper = await mountWorkspace(openSource)
    editor.draft = {
      job: { source: { path: '/media/Show/Show - S01E02.mkv' } },
      naming: {
        fields: {
          kind: 'episode',
          name: 'Anime.Show',
          separator: '.',
          season: 1,
          episode: 2,
          sub_title: 'The.Storm',
        },
      },
    }
    await flushPromises()
    const title = wrapper.find('[data-field="title"]')
    expect(title.text()).toBe('Anime Show · S01E02 · The Storm')
    expect(title.attributes('title')).toBe('Show - S01E02.mkv')
  })

  it("takes a group's file identity from its row", async () => {
    const wrapper = await mountWorkspace(openSource)
    editor.resolution = {
      rows: [
        {
          path: '/media/Show/Show - S01E02.mkv',
          naming: { fields: { kind: 'episode', name: 'Show', season: 1, episode: 2 } },
        },
      ],
    }
    await flushPromises()
    expect(wrapper.find('[data-field="title"]').text()).toBe('Show · S01E02')
  })

  it('keeps the file name for a name that is not an episode', async () => {
    const wrapper = await mountWorkspace(openSource)
    editor.draft = {
      job: { source: { path: '/media/Show/Show - S01E02.mkv' } },
      naming: { fields: { kind: 'movie', name: 'Heat', year: 1995 } },
    }
    await flushPromises()
    const title = wrapper.find('[data-field="title"]')
    expect(title.text()).toBe('Show - S01E02.mkv')
    expect(title.attributes('title')).toBeUndefined()
  })

  it('without a source, has one visible title and one Open files…, the primary one', async () => {
    const wrapper = await mountWorkspace()
    const title = wrapper.find('[data-field="title"]')
    expect(title.text()).toBe('No source open')
    expect(title.classes()).toContain('rf-sr-only')
    expect(wrapper.find('[role="tablist"]').exists()).toBe(false)
    const empty = wrapper.find('[data-state="empty"]')
    expect(empty.find('h2').text()).toBe('Open a video to start')
    expect(empty.text()).toContain('Ctrl+O')
    expect(empty.find('button').exists()).toBe(false)
    expect(wrapper.find('.sources-panel__empty').text()).not.toContain('No sources open')
    const open = wrapper.findAll('button').filter((button) => button.text() === 'Open files…')
    expect(open).toHaveLength(1)
    expect(open[0]?.classes()).not.toContain('p-button-outlined')
    await open[0]?.trigger('click')
    expect(sources.pick).toHaveBeenCalledTimes(1)
  })

  it('shows the title and an outlined Open files… once a source is open', async () => {
    const wrapper = await mountWorkspace(openSource)
    expect(wrapper.find('[data-field="title"]').classes()).not.toContain('rf-sr-only')
    expect(wrapper.find('.sources-panel__open-files').classes()).toContain('p-button-outlined')
  })

  it('moves the focus to Open files… when the last source goes away', async () => {
    const wrapper = await mountWorkspace(openSource)
    wrapper.find<HTMLElement>('[role="tab"][aria-selected="true"]').element.focus()
    sources.entries = []
    sources.activeId = null
    await flushPromises()
    expect(document.activeElement).toBe(wrapper.find('.sources-panel__open-files').element)
  })

  it('leaves the focus alone when the source changes under a control that stays', async () => {
    const wrapper = await mountWorkspace()
    const toggle = wrapper.find<HTMLButtonElement>('.preview-panel__toggle').element
    toggle.focus()
    openSource()
    await flushPromises()
    expect(document.activeElement).toBe(toggle)
  })

  it("gives other screens the workspace's place for the focus: the selected tab", async () => {
    await mountWorkspace(openSource)
    expect(focusWorkspace()).toBe(true)
    expect(document.activeElement?.textContent?.trim()).toBe('Summary')
  })

  it('starts with the preview shown, and keeps the user’s choice next time', async () => {
    const wrapper = await mountWorkspace(openSource)
    const toggle = () => wrapper.find('.preview-panel__toggle')
    expect(wrapper.find('.workspace__columns--preview-collapsed').exists()).toBe(false)
    expect(toggle().attributes('aria-expanded')).toBe('true')
    expect(toggle().attributes('aria-label')).toBe('Hide the preview')
    await toggle().trigger('click')
    expect(wrapper.find('.workspace__columns--preview-collapsed').exists()).toBe(true)
    expect(toggle().attributes('aria-expanded')).toBe('false')

    const closed = await mountWorkspace(openSource)
    expect(closed.find('.workspace__columns--preview-collapsed').exists()).toBe(true)
    await closed.find('.preview-panel__toggle').trigger('click')
    const opened = await mountWorkspace(openSource)
    expect(opened.find('.workspace__columns--preview-collapsed').exists()).toBe(false)
  })

  it('hides the preview on the tabs without the picture, and keeps a choice for each kind of tab', async () => {
    const wrapper = await mountWorkspace(openSource)
    const ui = useUiStore()
    const collapsed = () => wrapper.find('.workspace__columns--preview-collapsed').exists()
    const toggle = () => wrapper.find('.preview-panel__toggle')
    async function show(tab: EditorTabId): Promise<void> {
      ui.activeTab = tab
      await flushPromises()
    }

    expect(collapsed()).toBe(false)
    await show('audio')
    expect(collapsed()).toBe(true)
    expect(toggle().text()).toBe('Preview')
    expect(toggle().attributes('aria-label')).toBe('Show the preview')
    await toggle().trigger('click')
    expect(collapsed()).toBe(false)
    await show('tags')
    expect(collapsed()).toBe(false)
    await show('dimensions')
    await toggle().trigger('click')
    expect(collapsed()).toBe(true)
    await show('chapters')
    expect(collapsed()).toBe(false)

    const again = await mountWorkspace(openSource)
    expect(again.find('.workspace__columns--preview-collapsed').exists()).toBe(true)
    useUiStore().activeTab = 'subtitles'
    await flushPromises()
    expect(again.find('.workspace__columns--preview-collapsed').exists()).toBe(false)
  })

  it("leaves the source's length to the range button while the range is the whole source", async () => {
    const wrapper = await mountWorkspace(() => {
      openSource()
      editor.job = sampleJob() as never
      editor.target = { sourceId: 's1' } as never
    })
    expect(wrapper.find('[data-field="duration"]').exists()).toBe(false)
    editor.range = { kind: 'chapters', start: 2, end: 3 } as never
    await flushPromises()
    expect(wrapper.find('[data-field="duration"]').text()).toBe('1:02:05')
  })

  it('shows one programme strip: under the frame, or on top of the editor while the preview is collapsed', async () => {
    const wrapper = await mountWorkspace(() => {
      openSource()
      editor.job = sampleJob() as never
      editor.target = { sourceId: 's1' } as never
    })
    const ui = useUiStore()
    const strips = () => wrapper.findAll('[data-component="programme-strip"]')
    const docked = () => wrapper.find('.workspace__editor [data-docked="true"]')
    const inPanel = () => wrapper.find('.preview-panel [data-component="programme-strip"]')

    expect(strips()).toHaveLength(1)
    expect(inPanel().exists()).toBe(true)
    ui.activeTab = 'audio'
    await flushPromises()
    expect(strips()).toHaveLength(1)
    expect(docked().exists()).toBe(true)
    // Below the tabs, so that a tab does not move when the strip comes or goes.
    expect(docked().element.previousElementSibling?.getAttribute('role')).not.toBe('tabpanel')
    expect(wrapper.find('.workspace__editor [role="tablist"]').exists()).toBe(true)

    await wrapper.find('.preview-panel__toggle').trigger('click')
    expect(strips()).toHaveLength(1)
    expect(inPanel().exists()).toBe(true)
    ui.activeTab = 'dimensions'
    await flushPromises()
    await wrapper.find('.preview-panel__toggle').trigger('click')
    expect(strips()).toHaveLength(1)
    expect(docked().exists()).toBe(true)
  })

  it('starts the docked strip folded on Tags, and on Chapters without source chapters', async () => {
    const wrapper = await mountWorkspace(() => {
      openSource()
      editor.job = sampleJob() as never
      editor.target = { sourceId: 's1' } as never
    })
    const ui = useUiStore()
    const expanded = () =>
      wrapper.get('.workspace__editor [data-action="fold-strip"]').attributes('aria-expanded')

    ui.activeTab = 'audio'
    await flushPromises()
    expect(expanded()).toBe('true')
    ui.activeTab = 'tags'
    await flushPromises()
    expect(expanded()).toBe('false')
    ui.activeTab = 'chapters'
    await flushPromises()
    expect(expanded()).toBe('false')
    sources.entries = [
      {
        ...sources.entries[0]!,
        source: {
          container: { duration: 3725.4 },
          chapters: [{ index: 0, start: 0, end: 60, title: 'Opening' }],
        } as SourceEntry['source'],
      },
    ]
    await flushPromises()
    expect(expanded()).toBe('true')
  })

  it('puts the group banner above the editor and the preview, not in the editor column', async () => {
    const wrapper = await mountWorkspace(openSource)
    const banner = wrapper.get('.workspace__banner')
    expect(banner.element.parentElement?.classList.contains('workspace__columns')).toBe(true)
    expect(banner.element.nextElementSibling?.classList.contains('workspace__editor')).toBe(true)
  })

  it('starts the crop store, which detects the crop whichever tab is shown', async () => {
    await mountWorkspace()
    expect(getActivePinia()?.state.value.crop).toBeDefined()
  })

  it('shows the first-run screen instead while FFmpeg cannot be used', async () => {
    const wrapper = await mountWorkspace(() => {
      useSystemStore().info = {
        tools: {
          ffmpeg: { name: 'ffmpeg', status: 'too_old', reason: 'FFmpeg 4.4 is too old' },
          ffprobe: { name: 'ffprobe', status: 'found' },
        },
      } as SystemInfo
    })
    expect(wrapper.find('[data-screen="first-run"]').text()).toContain('FFmpeg 4.4 is too old')
    expect(wrapper.find('.workspace__columns').exists()).toBe(false)
    expect(wrapper.find('.status-bar').exists()).toBe(false)

    useSystemStore().info = null
    await flushPromises()
    expect(wrapper.find('.workspace__columns').exists()).toBe(true)
  })

  describe('on a phone', () => {
    const PART_BOXES = {
      sources: '.sources-panel',
      edit: '.workspace__editor',
      preview: '.preview-panel',
    }

    it('shows one part and keeps the others mounted, out of reach', async () => {
      setPhoneLayout(true)
      const wrapper = await mountWorkspace(openSource)
      const reachable = () =>
        Object.entries(PART_BOXES)
          .filter(([, selector]) => wrapper.get(selector).attributes('inert') === undefined)
          .map(([part]) => part)
      expect(reachable()).toEqual(['sources'])
      const before = Object.values(PART_BOXES).map((selector) => wrapper.get(selector).element)
      await wrapper.get('[data-part="preview"]').trigger('click')
      expect(reachable()).toEqual(['preview'])
      expect(wrapper.get('[data-part="preview"]').attributes('aria-pressed')).toBe('true')
      await wrapper.get('[data-part="edit"]').trigger('click')
      expect(reachable()).toEqual(['edit'])
      expect(wrapper.get('.workspace__banner').attributes('inert')).toBeUndefined()

      setPhoneLayout(false)
      await flushPromises()
      expect(reachable()).toEqual(['sources', 'edit', 'preview'])
      expect(wrapper.find('.workspace-parts').exists()).toBe(false)
      expect(Object.values(PART_BOXES).map((selector) => wrapper.get(selector).element)).toEqual(
        before,
      )
    })

    it('has no way to an empty editor or preview', async () => {
      setPhoneLayout(true)
      const wrapper = await mountWorkspace()
      const disabled = () =>
        wrapper.findAll('[data-part]').map((button) => 'disabled' in button.attributes())
      expect(disabled()).toEqual([false, true, true])
      openSource()
      await flushPromises()
      expect(disabled()).toEqual([false, false, false])
    })

    it('has the whole preview with the strip, whatever the desktop folds', async () => {
      const wrapper = await mountWorkspace(() => {
        openSource()
        editor.job = sampleJob() as never
        editor.target = { sourceId: 's1' } as never
      })
      const ui = useUiStore()
      ui.activeTab = 'audio'
      await flushPromises()
      expect(wrapper.find('.preview-panel [data-component="programme-strip"]').exists()).toBe(false)
      setPhoneLayout(true)
      await flushPromises()
      expect(wrapper.find('.preview-panel [data-component="programme-strip"]').exists()).toBe(true)
      expect(wrapper.findAll('[data-component="programme-strip"]')).toHaveLength(1)
    })

    it('moves a focus that a hidden part had to the part that shows', async () => {
      setPhoneLayout(true)
      const wrapper = await mountWorkspace(openSource)
      const ui = useUiStore()
      wrapper.get<HTMLElement>('.sources-panel__open-files').element.focus()
      ui.part = 'edit'
      await flushPromises()
      expect(document.activeElement?.getAttribute('data-tab')).toBe('summary')
      ui.part = 'preview'
      await flushPromises()
      expect(document.activeElement?.getAttribute('data-part')).toBe('preview')
    })

    it('shows the part with the field that is typed in when the window becomes narrow', async () => {
      const wrapper = await mountWorkspace(openSource)
      const field = document.createElement('input')
      wrapper.get('.workspace__editor').element.append(field)
      field.focus()
      expect(useUiStore().part).toBe('sources')
      setPhoneLayout(true)
      await flushPromises()
      expect(useUiStore().part).toBe('edit')
      expect(document.activeElement).toBe(field)
    })
  })

  describe('the first start', () => {
    it('in the desktop app shows the tools before the workspace, once', async () => {
      Object.assign(platform, { kind: 'desktop' })
      const first = await mountWorkspace(() => {
        useSystemStore().info = working()
      })
      expect(first.find('[data-screen="first-run"]').exists()).toBe(true)
      expect(first.find('.workspace__columns').exists()).toBe(false)

      await first.find('.first-run__continue').trigger('click')
      await flushPromises()
      expect(first.find('.workspace__columns').exists()).toBe(true)
      expect(document.activeElement).toBe(first.find('.sources-panel__open-files').element)

      first.unmount()
      const second = await mountWorkspace(() => {
        useSystemStore().info = working()
      })
      expect(second.find('[data-screen="first-run"]').exists()).toBe(false)
      expect(second.find('.workspace__columns').exists()).toBe(true)
    })

    it('after the first start comes back only while FFmpeg cannot be used', async () => {
      Object.assign(platform, { kind: 'desktop' })
      localStorage.setItem(FIRST_RUN_KEY, 'true')
      const wrapper = await mountWorkspace(() => {
        useSystemStore().info = working()
      })
      expect(wrapper.find('.workspace__columns').exists()).toBe(true)

      const broken = working()
      broken.tools.ffmpeg = { ...broken.tools.ffmpeg, status: 'missing', reason: 'gone' }
      useSystemStore().info = broken
      await flushPromises()
      expect(wrapper.find('[data-screen="first-run"]').exists()).toBe(true)
      expect(wrapper.find('.first-run__continue').exists()).toBe(false)
    })

    it('in a browser goes straight to the workspace', async () => {
      const wrapper = await mountWorkspace(() => {
        useSystemStore().info = working()
      })
      expect(wrapper.find('[data-screen="first-run"]').exists()).toBe(false)
      expect(wrapper.find('.workspace__columns').exists()).toBe(true)
    })
  })
})
