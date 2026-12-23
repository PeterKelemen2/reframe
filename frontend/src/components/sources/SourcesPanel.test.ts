import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'

import { configureClient } from '@/api/client'
import { FakeServer } from '@/api/testing/fakes'
import type { JobSettings, MediaSource, QueueJob, Schemas, SourceEntry } from '@/api/types'
import { clipboard } from '@/components/batch/clipboard'
import { mountShell } from '@/components/shell/testing'
import { sampleJob, samplePreset } from '@/editor/testing/samples'
import { platform } from '@/platform'
import { type EditorTarget, useEditorStore } from '@/stores/editor'
import { templateOfPreset } from '@/stores/presets'
import { useQueueStore } from '@/stores/queue'
import { useSourcesStore } from '@/stores/sources'
import { useToastStore } from '@/stores/toasts'
import { useUiStore } from '@/stores/ui'

import SourcesPanel from './SourcesPanel.vue'

function media(path: string, warnings: string[] = []): MediaSource {
  return {
    schema_version: 1,
    ref: { path },
    container: { display_name: 'MKV', duration: 65 },
    video: [
      {
        index: 0,
        type_index: 0,
        kind: 'video',
        display_codec: 'H.264',
        width: 1920,
        height: 1080,
        vfr: false,
        field_order: 'progressive',
        rotation: 0,
        closed_captions: false,
      },
    ],
    warnings,
  }
}

function entry(path: string, warnings: string[] = []): SourceEntry {
  return { id: path.split('/').at(-1) ?? path, path, source: media(path, warnings) }
}

const episodes = ['E01', 'E02', 'E05'].map((name) => entry(`/m/show/Show.S01${name}.mkv`))
const movie = entry('/m/movie.mkv', ['The container reports no duration.'])

const grouping: Schemas['BatchGrouping'] = {
  groups: [
    {
      id: 'g1',
      name: 'Show S01',
      level: 'standard',
      representative: episodes[0]?.path ?? '',
      fingerprint: {} as Schemas['Fingerprint'],
      members: episodes.map((episode, index) => ({
        path: episode.path,
        season: 1,
        episode: [1, 2, 5][index],
        sub_title: index === 0 ? 'Pilot' : null,
        match: index === 2 ? 'near' : 'exact',
        differences: index === 2 ? ['1 extra track (English AC-3 2.0 "Commentary")'] : [],
      })),
    },
  ],
  issues: [],
}

const queue = vi.hoisted(() => ({ queueGroup: vi.fn<(id: string) => Promise<void>>() }))
vi.mock('@/composables/useQueueGroup', () => ({
  useQueueGroup: () => ({ busy: computed(() => false), queueGroup: queue.queueGroup }),
}))

const mounted: { unmount(): void }[] = []
let server: FakeServer

beforeEach(() => {
  server = new FakeServer()
  configureClient({ baseUrl: 'http://server', token: 't', fetch: server.fetch })
  queue.queueGroup.mockReset().mockResolvedValue()
  clipboard.value = null
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function mountPanel(
  state: (
    sources: ReturnType<typeof useSourcesStore>,
    editor: ReturnType<typeof useEditorStore>,
  ) => void = () => {},
) {
  let store: ReturnType<typeof useSourcesStore> | undefined
  let editorStore: ReturnType<typeof useEditorStore> | undefined
  const result = await mountShell(SourcesPanel, {
    setup: () => {
      store = useSourcesStore()
      editorStore = useEditorStore()
      state(store, editorStore)
    },
  })
  mounted.push(result.wrapper)
  if (store === undefined || editorStore === undefined) throw new Error('no store')
  const sources = store
  const editor = editorStore
  return {
    wrapper: result.wrapper,
    sources,
    editor,
    select: vi.spyOn(sources, 'select').mockResolvedValue(),
    removeMany: vi.spyOn(sources, 'removeMany').mockResolvedValue(),
    showFile: vi.spyOn(editor, 'showFile').mockResolvedValue(),
    editGroup: vi.spyOn(editor, 'editGroup').mockResolvedValue(true),
    mergeIntoGroup: vi.spyOn(editor, 'mergeIntoGroup').mockResolvedValue(),
  }
}

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)
const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const item = (id: string) => $(`[data-key="source:${id}"]`) as HTMLElement
const groupItem = () => $('[data-key="group:g1"]') as HTMLElement
const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim()
/** A tree item's level and its place among its siblings. */
const place = (row: HTMLElement) =>
  ['aria-level', 'aria-posinset', 'aria-setsize'].map((name) => row.getAttribute(name))

const INLINE = new Set(['A', 'B', 'EM', 'I', 'SMALL', 'SPAN', 'STRONG'])

/**
 * Text as axe computes a name: `aria-label` replaces content, hidden parts drop out, and only
 * block elements are set apart, so two spans with no space between them run together.
 */
function spoken(node: Node): string {
  if (node instanceof Element) {
    if (node.getAttribute('aria-hidden') === 'true') return ''
    const label = node.getAttribute('aria-label')
    const content = label ?? [...node.childNodes].map(spoken).join('')
    return INLINE.has(node.tagName) ? content : ` ${content} `
  }
  return node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '') : ''
}

/** Text as the screen shows it: none of the text for screen readers only or of hidden parts. */
function shown(node: Node): string {
  if (node instanceof Element) {
    if (node.matches('.rf-sr-only, [aria-hidden="true"]')) return ''
    return [...node.childNodes].map(shown).filter(Boolean).join(' ')
  }
  return node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '').trim() : ''
}

function referenced(element: HTMLElement, attribute: string): string | undefined {
  const ids = element.getAttribute(attribute)
  if (ids === null) return undefined
  return ids
    .split(/\s+/)
    .map((id) => {
      const target = document.getElementById(id)
      return target === null ? '' : spoken(target)
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
}

async function key(name: string): Promise<void> {
  const target = document.activeElement ?? document.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
  await flushPromises()
}

/** A job of the queue that reads `path`. */
function queueJob(path: string, state: QueueJob['state']): QueueJob {
  return { id: path, state, settings: { source: { path } } } as QueueJob
}

function withShow(sources: ReturnType<typeof useSourcesStore>): void {
  sources.entries = [movie, ...episodes]
  sources.grouping = grouping
  sources.activeId = 'movie.mkv'
}

describe('the sources panel', () => {
  it('shows each source with its short line and its warnings, the active one marked', async () => {
    await mountPanel(withShow)
    expect(text(item('movie.mkv').querySelector('[data-field="summary"]'))).toBe(
      'MKV · 1:05 · H.264 1920×1080',
    )
    expect($$('[data-field="warning"]').map(text)).toEqual([
      'The container reports no duration. (probe warning)',
    ])
    expect(item('movie.mkv').getAttribute('aria-selected')).toBe('true')
    expect(item('Show.S01E01.mkv').getAttribute('aria-selected')).toBe('false')
  })

  it('names a source by all its visible text in order, without its remove button', async () => {
    await mountPanel(withShow)
    expect(referenced(item('movie.mkv'), 'aria-labelledby')).toBe(
      'movie.mkv MKV · 1:05 · H.264 1920×1080 The container reports no duration. (probe warning)',
    )
    expect(referenced(item('Show.S01E05.mkv'), 'aria-labelledby')).toBe(
      'Near match: in the group, with small differences E05 1 extra track (English AC-3 2.0 "Commentary")',
    )
    expect(referenced(item('Show.S01E01.mkv'), 'aria-labelledby')).toBe(
      'Matches the group E01 Pilot',
    )
    // Speech input finds a row by what it shows (WCAG 2.5.3): its visible words, unbroken.
    for (const row of [item('movie.mkv'), item('Show.S01E05.mkv'), item('Show.S01E01.mkv')]) {
      const name = referenced(row, 'aria-labelledby')?.replace(/ \(probe warning\)$/, '')
      expect(name).toContain(shown(row))
    }
  })

  it('marks the files that a waiting, running or paused job of the queue reads', async () => {
    await mountPanel(withShow)
    useQueueStore().jobs = [
      queueJob('/m/show/Show.S01E01.mkv', 'waiting'),
      queueJob('/m/show/Show.S01E02.mkv', 'done'),
      queueJob('/m/movie.mkv', 'running'),
    ]
    await flushPromises()
    const marked = $$('[data-state="queued"]').map((mark) => mark.closest('[data-key]'))
    expect(marked).toEqual([item('Show.S01E01.mkv'), item('movie.mkv')])
    expect(referenced(item('Show.S01E01.mkv'), 'aria-labelledby')).toBe(
      'Matches the group E01 Pilot In the queue',
    )
    expect($('[data-state="queued"] svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('shows a group with its size, level and near matches, its members by episode', async () => {
    await mountPanel(withShow)
    expect(text($('.sources-panel__group-name'))).toBe('Show S01')
    expect(text($('.sources-panel__group-count'))).toBe('3 files')
    expect($$('.sources-panel__group-meta').map((meta) => [...meta.children].map(text))).toEqual([
      ['Same tracks', '', 'Edit group'],
      ['1 near match'],
    ])
    expect(
      groupItem().querySelector('[data-action="group-help"]')?.getAttribute('aria-label'),
    ).toBe('About group “Show S01”')
    expect($$('.sources-panel__member .source-item__label').map(text)).toEqual([
      'E01',
      'E02',
      'E05',
    ])
    // The episode leads; its file name is the row's tooltip.
    const shownEpisodes = $$('.sources-panel__member .source-item__episode')
    expect(shownEpisodes.map(text)).toEqual(['E01 Pilot', 'E02', 'E05'])
    expect(shownEpisodes.map((found) => found.title)).toEqual(
      episodes.map((episode) => episode.path),
    )
    expect($$('.sources-panel__member').map((row) => row.dataset.match)).toEqual([
      'exact',
      'exact',
      'near',
    ])
    expect($$('[data-field="difference"]').map(text)).toEqual([
      '1 extra track (English AC-3 2.0 "Commentary")',
    ])
  })

  it('puts the members after their group as tree items of the next level, not inside it', async () => {
    await mountPanel(editing)
    // Inside it, a group's name and visible text would hold every member's.
    expect(groupItem().querySelector('[role="treeitem"]')).toBeNull()
    const rows = $$('[role="tree"] > [role="treeitem"]')
    // The groups come first, the files in no group after them.
    expect(rows.map((row) => row.dataset.key)).toEqual([
      'group:g1',
      'source:Show.S01E01.mkv',
      'source:Show.S01E02.mkv',
      'source:Show.S01E05.mkv',
      'source:movie.mkv',
    ])
    expect(rows.map(place)).toEqual([
      ['1', '1', '2'],
      ['2', '1', '3'],
      ['2', '2', '3'],
      ['2', '3', '3'],
      ['1', '2', '2'],
    ])
    expect($('.sources-panel__group-name')?.title).toBe('Show S01')
  })

  it('collapses and expands a group with a click and with the arrow keys', async () => {
    await mountPanel(withShow)
    $('.sources-panel__group-head')?.click()
    await flushPromises()
    expect(groupItem().getAttribute('aria-expanded')).toBe('false')
    expect($$('.sources-panel__member')).toEqual([])
    groupItem().focus()
    await key('ArrowRight')
    expect(groupItem().getAttribute('aria-expanded')).toBe('true')
    await key('ArrowRight')
    expect(document.activeElement).toBe(item('Show.S01E01.mkv'))
    await key('ArrowLeft')
    expect(document.activeElement).toBe(groupItem())
    await key('ArrowLeft')
    expect(groupItem().getAttribute('aria-expanded')).toBe('false')
    await key('Enter')
    expect(groupItem().getAttribute('aria-expanded')).toBe('true')
  })

  it('chooses a source with a click', async () => {
    const { select } = await mountPanel(withShow)
    item('Show.S01E05.mkv').click()
    await flushPromises()
    expect(select).toHaveBeenCalledExactlyOnceWith('Show.S01E05.mkv')
  })

  it('goes to the editor on a phone also for the file that is open already', async () => {
    const { sources } = await mountPanel(withShow)
    const ui = useUiStore()
    ui.part = 'sources'
    item('movie.mkv').click()
    await flushPromises()
    expect(ui.part).toBe('edit')

    // The same file again from the file browser, which the store answers without a new session.
    ui.part = 'sources'
    const pick = vi.spyOn(sources, 'pick').mockResolvedValue()
    $('[data-action="open-files"]')?.click()
    await flushPromises()
    expect(ui.part).toBe('sources')
    pick.mockImplementation(async () => {
      sources.activeId = 'movie.mkv'
      sources.entries = [...sources.entries]
    })
    $('[data-action="open-files"]')?.click()
    await flushPromises()
    expect(ui.part).toBe('edit')
  })

  it('names each row’s ⋯ button by its file or group, and says whether its menu is open', async () => {
    await mountPanel(withShow)
    const source = $('[data-key="source:movie.mkv"] [data-action="source-menu"]') as HTMLElement
    const group = $('[data-action="group-menu"]') as HTMLElement
    expect(source.getAttribute('aria-label')).toBe('Actions for movie.mkv')
    expect(group.getAttribute('aria-label')).toBe('Actions for Show S01')
    for (const button of [source, group]) {
      expect(button.getAttribute('aria-haspopup')).toBe('menu')
      expect(button.getAttribute('aria-expanded')).toBe('false')
    }

    source.click()
    await flushPromises()
    expect(source.getAttribute('aria-expanded')).toBe('true')
    expect(group.getAttribute('aria-expanded')).toBe('false')
    const menu = source.getAttribute('aria-controls')
    expect(menu).not.toBeNull()
    expect(document.getElementById(menu!)).not.toBeNull()

    $('[data-menu="sources"] [role="menubar"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    await flushPromises()
    expect(source.getAttribute('aria-expanded')).toBe('false')
    expect(source.hasAttribute('aria-controls')).toBe(false)
  })

  it('moves with the arrow keys, Home and End, and chooses with Enter', async () => {
    const { select } = await mountPanel(withShow)
    expect(item('movie.mkv').tabIndex).toBe(0)
    expect(groupItem().tabIndex).toBe(-1)
    groupItem().focus()
    await key('ArrowDown')
    await key('ArrowDown')
    expect(document.activeElement).toBe(item('Show.S01E02.mkv'))
    expect(item('Show.S01E02.mkv').tabIndex).toBe(0)
    await key('Enter')
    expect(select).toHaveBeenCalledExactlyOnceWith('Show.S01E02.mkv')
    await key('End')
    expect(document.activeElement).toBe(item('movie.mkv'))
    await key('ArrowUp')
    expect(document.activeElement).toBe(item('Show.S01E05.mkv'))
    await key('Home')
    expect(document.activeElement).toBe(groupItem())
    await key('ArrowUp')
    expect(document.activeElement).toBe(groupItem())
  })

  it('heads the files in no group under the groups, for the eye only', async () => {
    await mountPanel(withShow)
    const heading = $('[data-field="other-files"]')
    expect(text(heading)).toBe('Other files 1')
    expect(heading?.getAttribute('aria-hidden')).toBe('true')
    expect(heading?.nextElementSibling?.getAttribute('data-key')).toBe('source:movie.mkv')
  })

  it('asks before Delete removes a source, then moves the focus to the next one', async () => {
    const { sources, removeMany } = await mountPanel(withShow)
    removeMany.mockImplementation(async (ids) => {
      sources.entries = sources.entries.filter((found) => !ids.includes(found.id))
    })
    item('Show.S01E01.mkv').focus()
    await key('Delete')
    expect(text($('[data-state="confirm-remove"] p'))).toBe(
      'Remove Show.S01E01.mkv from the sources?',
    )
    expect(removeMany).not.toHaveBeenCalled()
    expect(document.activeElement).toBe($('[data-action="confirm-remove"]'))
    $('[data-action="confirm-remove"]')?.click()
    await flushPromises()
    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['Show.S01E01.mkv'])
    expect($('[data-state="confirm-remove"]')).toBeNull()
    expect(document.activeElement).toBe(item('Show.S01E02.mkv'))
  })

  it('keeps the source on Escape and gives the focus back', async () => {
    const { removeMany } = await mountPanel(withShow)
    item('movie.mkv').focus()
    await key('Delete')
    await key('Escape')
    expect($('[data-state="confirm-remove"]')).toBeNull()
    expect(removeMany).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(item('movie.mkv'))
  })

  it('asks to remove every source of a group from its row', async () => {
    const { removeMany } = await mountPanel(withShow)
    groupItem().focus()
    await key('Delete')
    expect(text($('[data-state="confirm-remove"] p'))).toBe('Remove these 3 sources?')
    $('[data-action="confirm-remove"]')?.click()
    await flushPromises()
    expect(removeMany).toHaveBeenCalledExactlyOnceWith(episodes.map((episode) => episode.id))
  })

  it('removes through the row’s button after the same question', async () => {
    const { removeMany } = await mountPanel(withShow)
    item('movie.mkv').querySelector<HTMLElement>('[data-action="remove"]')?.click()
    await flushPromises()
    expect(text($('[data-state="confirm-remove"] p'))).toBe('Remove movie.mkv from the sources?')
    $('[data-action="confirm-remove"]')?.click()
    await flushPromises()
    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['movie.mkv'])
  })

  it('has every action of a row, and its removal, in the menu of the row’s button', async () => {
    const { removeMany, select } = await mountPanel(withShow)
    item('movie.mkv').querySelector<HTMLElement>('[data-action="source-menu"]')?.click()
    await flushPromises()
    expect(select).not.toHaveBeenCalled()
    expect(menuItem('Copy audio settings')).toBeDefined()
    menuItem('Remove')?.querySelector<HTMLElement>('.p-contextmenu-item-content')?.click()
    await flushPromises()
    $('[data-action="confirm-remove"]')?.click()
    await flushPromises()
    expect(removeMany).toHaveBeenCalledExactlyOnceWith(['movie.mkv'])

    $('[data-action="group-menu"]')?.click()
    await flushPromises()
    expect(menuItem('Add group to queue')).toBeDefined()
    expect(menuItem('Remove')).toBeDefined()
  })

  it('shows each probe run with its progress; the count once the task gives one', async () => {
    await mountPanel((sources) => {
      sources.probing = [
        { taskId: 't1', paths: ['/m/show'], progress: null, message: 'Probing show' },
        { taskId: 't2', paths: ['/m/a.mkv', '/m/b.mkv'], progress: 0.25, message: '1/4 files' },
      ]
    })
    const runs = $$('[data-state="probing"]')
    expect(runs.map((run) => text(run.querySelector('.sources-panel__run-label')))).toEqual([
      'Reading show…',
      'Reading 2 items…',
    ])
    expect(runs[0]?.querySelector('.sources-panel__run-message')).toBeNull()
    expect(text(runs[1]?.querySelector('.sources-panel__run-message') ?? null)).toBe('1/4 files')
    expect(runs[1]?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('25')
    expect($('[data-state="no-sources"]')).toBeNull()
  })

  it('says what a season folder does when nothing is open', async () => {
    await mountPanel()
    expect(text($('[data-state="no-sources"]'))).toBe(
      'A season folder opens as one group: its episodes share one set of settings.',
    )
  })

  it('opens files, a folder, or a folder with its subfolders', async () => {
    const { sources } = await mountPanel()
    const pick = vi.spyOn(sources, 'pick').mockResolvedValue()
    const pickFolder = vi.spyOn(sources, 'pickFolder').mockResolvedValue()
    $('[data-action="open-files"]')?.click()
    $('[data-action="open-folder"]')?.click()
    const more = $('[data-action="open-folder-more"]') as HTMLElement
    expect(more.getAttribute('aria-label')).toBe('More ways to open a folder')
    expect(more.getAttribute('aria-haspopup')).toBe('menu')
    more.click()
    await flushPromises()
    expect(more.getAttribute('aria-expanded')).toBe('true')
    const recursive = $('[data-action="open-folder-recursive"]') as HTMLElement
    expect(text(recursive)).toBe('Open a folder and its subfolders…')
    recursive.querySelector<HTMLElement>('.p-menu-item-content')?.click()
    await flushPromises()
    expect(pick).toHaveBeenCalledOnce()
    expect(pickFolder.mock.calls).toEqual([[{ recursive: false }], [{ recursive: true }]])
  })

  it('opens the paths of files dropped on the desktop window, until the panel goes', async () => {
    let dropped: ((paths: string[]) => void) | null = null
    const stop = vi.fn<() => void>()
    vi.spyOn(platform, 'onFilesDropped').mockImplementation((callback) => {
      dropped = callback
      return stop
    })
    const { wrapper, sources } = await mountPanel()
    const open = vi.spyOn(sources, 'open').mockResolvedValue([])
    ;(dropped as ((paths: string[]) => void) | null)?.(['/m/a.mkv'])
    expect(open).toHaveBeenCalledExactlyOnceWith(['/m/a.mkv'])
    wrapper.unmount()
    mounted.splice(0)
    expect(stop).toHaveBeenCalledOnce()
  })

  it('moves to the item whose name starts with the typed keys', async () => {
    const { select } = await mountPanel(withShow)
    item('movie.mkv').focus()
    await key('s')
    expect(document.activeElement).toBe(groupItem())
    await key('e')
    expect(document.activeElement).toBe(groupItem())
    await new Promise((resolve) => setTimeout(resolve, 600))
    await key('e')
    expect(document.activeElement).toBe(item('Show.S01E01.mkv'))
    await key('e')
    expect(document.activeElement).toBe(item('Show.S01E02.mkv'))
    await new Promise((resolve) => setTimeout(resolve, 600))
    await key('M')
    expect(document.activeElement).toBe(item('movie.mkv'))
    expect(select).not.toHaveBeenCalled()
  })

  it('reads a changed source again from its context menu, for the keyboard', async () => {
    const { sources } = await mountPanel((store) => {
      store.entries = [{ id: 'gone.mkv', path: '/m/gone.mkv', source: null }, movie]
    })
    const open = vi.spyOn(sources, 'open').mockResolvedValue([])
    item('movie.mkv').focus()
    await key('ContextMenu')
    expect(menuItems().some((found) => found.getAttribute('aria-label') === 'Read it again')).toBe(
      false,
    )
    await menuKey('Escape', 'Escape')
    item('gone.mkv').focus()
    await key('ContextMenu')
    await vi.waitFor(() =>
      expect($('.p-contextmenu [role="menubar"]')?.getAttribute('aria-activedescendant')).toBe(
        menuItem('Read it again').id,
      ),
    )
    await menuKey('Enter', 'Enter')
    expect(open).toHaveBeenCalledExactlyOnceWith(['/m/gone.mkv'], { select: false })
  })

  it('offers to read a source again whose file changed or is gone', async () => {
    const { sources } = await mountPanel((store) => {
      store.entries = [{ id: 'gone.mkv', path: '/m/gone.mkv', source: null }]
    })
    const open = vi.spyOn(sources, 'open').mockResolvedValue([])
    expect(text($('[data-state="stale"] span'))).toBe(
      'The file changed or is gone since it was read.',
    )
    $('[data-action="reprobe"]')?.click()
    await flushPromises()
    expect(open).toHaveBeenCalledExactlyOnceWith(['/m/gone.mkv'], { select: false })
  })
})

const TEMPLATE = templateOfPreset(samplePreset())

function editing(
  sources: ReturnType<typeof useSourcesStore>,
  editor: ReturnType<typeof useEditorStore>,
): void {
  withShow(sources)
  sources.activeId = 'Show.S01E01.mkv'
  editor.target = {
    kind: 'group',
    groupId: 'g1',
    sourceId: 'Show.S01E01.mkv',
    job: sampleJob(),
    template: TEMPLATE,
    presetId: null,
    overrides: {},
    scope: 'group',
  }
}

function jobOf(id: string): JobSettings {
  const job = sampleJob()
  job.source = { path: `/m/${id}`, fingerprint: null }
  return job
}

function openJob(id: string) {
  return (
    sources: ReturnType<typeof useSourcesStore>,
    editor: ReturnType<typeof useEditorStore>,
  ) => {
    withShow(sources)
    sources.activeId = id
    editor.target = { kind: 'job', sourceId: id, job: jobOf(id) }
  }
}

const menuItems = () => $$('.p-contextmenu [role="menuitem"]')
const menuItem = (label: string) =>
  menuItems().find((found) => found.getAttribute('aria-label') === label) as HTMLElement

async function menuKey(name: string, code: string): Promise<void> {
  const list = $('.p-contextmenu [role="menubar"]') as HTMLElement
  list.focus()
  list.dispatchEvent(new KeyboardEvent('keydown', { key: name, code, bubbles: true }))
  await flushPromises()
}

async function rightClick(element: HTMLElement): Promise<void> {
  element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  await flushPromises()
}

async function choose(label: string): Promise<void> {
  menuItem(label).querySelector<HTMLElement>('.p-contextmenu-item-content')?.click()
  await flushPromises()
}

describe('a batch group in the sources panel', () => {
  it('marks the edited group, and shows its members in the group rather than as jobs', async () => {
    const { select, showFile } = await mountPanel(editing)
    expect(groupItem().getAttribute('aria-current')).toBe('true')
    expect(text(groupItem().querySelector('[data-field="editing"]'))).toBe('Editing')
    // The group's mark runs down its members, which follow it in the tree, not the loose file.
    expect($$('.sources-panel__member--edited').map((row) => row.dataset.key)).toEqual([
      'source:Show.S01E01.mkv',
      'source:Show.S01E02.mkv',
      'source:Show.S01E05.mkv',
    ])
    item('Show.S01E05.mkv').click()
    await flushPromises()
    item('Show.S01E02.mkv').focus()
    await key('Enter')
    expect(showFile.mock.calls).toEqual([['Show.S01E05.mkv'], ['Show.S01E02.mkv']])
    item('movie.mkv').click()
    await flushPromises()
    expect(select).toHaveBeenCalledExactlyOnceWith('movie.mkv')
  })

  it('opens a member as one job while no group is edited', async () => {
    const { select, showFile } = await mountPanel(openJob('movie.mkv'))
    expect(groupItem().getAttribute('aria-current')).toBeNull()
    item('Show.S01E02.mkv').click()
    await flushPromises()
    expect(select).toHaveBeenCalledExactlyOnceWith('Show.S01E02.mkv')
    expect(showFile).not.toHaveBeenCalled()
  })

  it('edits a group from its row, its one action: the status bar queues, the banner checks', async () => {
    const { editGroup } = await mountPanel(withShow)
    const actions = groupItem().querySelectorAll('.sources-panel__group-actions button')
    expect([...actions].map(text)).toEqual(['Edit group'])
    groupItem().querySelector<HTMLElement>('[data-action="edit-group"]')?.click()
    await flushPromises()
    expect(editGroup).toHaveBeenCalledExactlyOnceWith('g1')
    expect(groupItem().getAttribute('aria-expanded')).toBe('true')
  })

  it('leaves Enter and Space to a button of the group’s row', async () => {
    await mountPanel(withShow)
    const edit = groupItem().querySelector<HTMLElement>('[data-action="edit-group"]')!
    edit.focus()
    const events = ['Enter', ' '].map((name) => {
      const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })
      edit.dispatchEvent(event)
      return event
    })
    await flushPromises()
    expect(events.map((event) => event.defaultPrevented)).toEqual([false, false])
    expect(groupItem().getAttribute('aria-expanded')).toBe('true')
  })

  it('shows no actions on the edited group’s row; its menu checks it without editing it again', async () => {
    const { editGroup } = await mountPanel(editing)
    const openMatrix = vi.spyOn(useUiStore(), 'openMatrix')
    expect(groupItem().querySelector('.sources-panel__group-actions')).toBeNull()
    await rightClick(groupItem())
    expect(
      menuItems()
        .slice(0, 2)
        .map((found) => found.getAttribute('aria-label')),
    ).toEqual(['Check group', 'Add group to queue'])
    await choose('Check group')
    expect(editGroup).not.toHaveBeenCalled()
    expect(openMatrix).toHaveBeenCalledOnce()
  })

  it('explains the group row in its help: its level, the Editing mark, a near match', async () => {
    await mountPanel(editing)
    const button = groupItem().querySelector<HTMLElement>('[data-action="group-help"]')
    // Out of the Tab order as the row's other buttons; the context menu opens it.
    expect(button?.getAttribute('tabindex')).toBe('-1')
    button?.click()
    await flushPromises()
    const popup = document.getElementById(button?.getAttribute('aria-controls') ?? '')
    expect($$('.rf-help__entry dt').map(text)).toEqual(['Same tracks', 'Editing', 'Near match'])
    expect(text(popup)).toContain(
      "Grouped because each file's tracks have the same codec, channels and language.",
    )
    expect(text(popup)).toContain('unless Apply edits to is This file only')
    // A click on the help does not fold the group.
    expect(groupItem().getAttribute('aria-expanded')).toBe('true')
  })

  it('opens the group help from the context menu with the focus in it', async () => {
    await mountPanel(withShow)
    groupItem().focus()
    await key('ContextMenu')
    await choose('About this group')
    await vi.waitFor(() =>
      expect(document.activeElement?.classList.contains('rf-help__content')).toBe(true),
    )
    expect($$('.rf-help__entry dt').map(text)).toContain('Same tracks')
  })

  it('offers no Check group for a group that is not edited: it would quietly edit it', async () => {
    const { editGroup } = await mountPanel(withShow)
    await rightClick(groupItem())
    expect(menuItems().some((found) => found.getAttribute('aria-label') === 'Check group')).toBe(
      false,
    )
    await choose('Add group to queue')
    expect(queue.queueGroup).toHaveBeenCalledExactlyOnceWith('g1')
    expect(editGroup).not.toHaveBeenCalled()
  })

  it('opens the context menu with Shift+F10 and the context menu key, and its actions work', async () => {
    const { editGroup } = await mountPanel(withShow)
    groupItem().focus()
    groupItem().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true }),
    )
    await flushPromises()
    expect(
      menuItems()
        .slice(0, 2)
        .map((found) => found.getAttribute('aria-label')),
    ).toEqual(['Edit group', 'Add group to queue'])
    // The menu has the focus, on its first item.
    const list = $('.p-contextmenu [role="menubar"]') as HTMLElement
    await vi.waitFor(() => expect(document.activeElement).toBe(list))
    expect(list.getAttribute('aria-activedescendant')).toBe(menuItems()[0]?.id)
    list.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }))
    await flushPromises()
    expect(editGroup).toHaveBeenCalledExactlyOnceWith('g1')

    item('movie.mkv').focus()
    await key('ContextMenu')
    expect(menuItem('Copy audio settings')).toBeDefined()
    await menuKey('Escape', 'Escape')
    await new Promise((resolve) => setTimeout(resolve))
    expect(document.activeElement).toBe(item('movie.mkv'))
  })

  it('copies a section of the open job from its row only', async () => {
    await mountPanel(openJob('Show.S01E01.mkv'))
    await rightClick(item('Show.S01E02.mkv'))
    expect(menuItem('Copy audio settings').getAttribute('aria-disabled')).toBe('true')
    await rightClick(item('Show.S01E01.mkv'))
    expect(menuItems().map((found) => found.getAttribute('aria-label'))).toEqual([
      'Copy dimensions settings',
      'Copy filters settings',
      'Copy video settings',
      'Copy audio settings',
      'Copy subtitles settings',
      'Copy chapter options',
      'Copy tags',
      'Copy output naming settings',
      'Apply to group…',
    ])
    await choose('Copy audio settings')
    expect(clipboard.value).toEqual({
      from: 'job',
      section: 'audio',
      job: jobOf('Show.S01E01.mkv'),
      sourceId: 'Show.S01E01.mkv',
    })
  })

  it('copies a section of the edited group’s template from the group’s row only', async () => {
    await mountPanel(editing)
    await rightClick(item('Show.S01E01.mkv'))
    expect(menuItem('Copy audio settings').getAttribute('aria-disabled')).toBe('true')
    await rightClick(groupItem())
    await choose('Copy subtitles settings')
    expect(clipboard.value).toEqual({
      from: 'group',
      section: 'subtitles',
      template: TEMPLATE,
      groupId: 'g1',
    })
  })

  it('pastes a job’s section into a group', async () => {
    const { mergeIntoGroup } = await mountPanel(openJob('movie.mkv'))
    await rightClick(groupItem())
    expect(menuItems().some((found) => found.getAttribute('aria-label')?.startsWith('Paste'))).toBe(
      false,
    )
    const job = jobOf('Show.S01E05.mkv')
    clipboard.value = { from: 'job', section: 'audio', job, sourceId: 'Show.S01E05.mkv' }
    await rightClick(groupItem())
    await choose('Paste audio settings')
    expect(mergeIntoGroup).toHaveBeenCalledExactlyOnceWith('g1', job, 'Show.S01E05.mkv', ['audio'])
    expect(useToastStore().items.map((toast) => toast.summary)).toEqual([
      'Audio pasted into Show S01',
    ])
  })

  it('pastes a section into another file: opened first, then one undo step', async () => {
    const { editor, select } = await mountPanel(openJob('movie.mkv'))
    const before = jobOf('Show.S01E02.mkv')
    select.mockImplementation(async (id) => {
      editor.target = { kind: 'job', sourceId: id, job: before } as EditorTarget
    })
    const resolved = jobOf('Show.S01E02.mkv')
    resolved.audio = [{ ...resolved.audio![0]!, encoder: 'libopus', bitrate: 448 }]
    server
      .on('POST /api/batch/derive', TEMPLATE)
      .on('POST /api/batch/resolve', { rows: [{ path: '/m/x', job: resolved, status: 'ok' }] })
    clipboard.value = {
      from: 'job',
      section: 'audio',
      job: jobOf('movie.mkv'),
      sourceId: 'movie.mkv',
    }
    await rightClick(item('Show.S01E02.mkv'))
    await choose('Paste audio settings')
    expect(select).toHaveBeenCalledExactlyOnceWith('Show.S01E02.mkv')
    expect(editor.job?.audio).toEqual(resolved.audio)
    expect(editor.job?.subtitles).toEqual(before.subtitles)
    editor.undo()
    expect(editor.job?.audio).toEqual(before.audio)
    expect(editor.canUndo).toBe(false)
  })

  it('offers Apply to group only on the open job’s row of a group member', async () => {
    await mountPanel(openJob('movie.mkv'))
    await rightClick(item('movie.mkv'))
    expect(menuItem('Apply to group…')).toBeUndefined()
    await rightClick(item('Show.S01E02.mkv'))
    expect(menuItem('Apply to group…')).toBeUndefined()

    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    await mountPanel(openJob('Show.S01E02.mkv'))
    await rightClick(item('Show.S01E02.mkv'))
    await choose('Apply to group…')
    expect(text($('[data-dialog="apply-to-group"] .p-dialog-title'))).toBe(
      'Apply to group “Show S01”',
    )
  })
})
