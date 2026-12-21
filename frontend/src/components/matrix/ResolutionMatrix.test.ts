import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'

import type { BatchResolution, Fix, JsonPatchOp, SourceEntry } from '@/api/types'
import { createAppI18n } from '@/i18n'
import type { EditorTarget } from '@/stores/editor'

import ResolutionMatrix from './ResolutionMatrix.vue'
import {
  animeResolution,
  animeSources,
  fixedE11,
  pickedE05,
  pickedOverrides,
  sourceIdOf,
  withRow,
  withSharedWarnings,
} from './testing'

// Test doubles of the editor and sources stores: the members their contracts give.
const editor = reactive({
  target: null as EditorTarget | null,
  pickTrack: vi.fn<(id: string, kind: string, rule: number, stream: number | null) => void>(),
  resetTrack: vi.fn<(id: string, kind: string, rule: number) => void>(),
  setNameField: vi.fn<(id: string, field: string, value: string | null) => void>(),
  applyRowFix: vi.fn<(id: string, fix: Fix) => Promise<void>>(async () => {}),
  applyGroupFix: vi.fn<(fix: Fix) => Promise<void>>(async () => {}),
})
const sources = reactive({ entries: [] as SourceEntry[] })
vi.mock('@/stores/editor', () => ({ useEditorStore: () => editor }))
vi.mock('@/stores/sources', () => ({ useSourcesStore: () => sources }))

function group(overrides: Record<string, JsonPatchOp[]> = {}): EditorTarget {
  return {
    kind: 'group',
    groupId: 'g',
    sourceId: sourceIdOf(1),
    job: {} as never,
    template: {} as never,
    presetId: null,
    overrides,
    scope: 'group',
  }
}

const mounted: { unmount(): void }[] = []

/** Past the virtual scroller's first layout, which comes after the mount. */
async function settle(): Promise<void> {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await flushPromises()
}

async function mountMatrix(
  resolution: BatchResolution = animeResolution(),
  props: { problemsOnly?: boolean; focus?: string | null } = {},
) {
  const wrapper = mount(ResolutionMatrix, {
    props: { resolution, problemsOnly: false, focus: null, ...props },
    attachTo: document.body,
    global: {
      plugins: [createPinia(), createAppI18n(), [PrimeVue, { theme: 'none' }]],
      // The popover says it is shown from its enter transition.
      stubs: { transition: false },
    },
  })
  mounted.push(wrapper)
  await settle()
  return wrapper
}

/** Each shown row's mark and label: `⚠ E05`. */
function rowLabels(): string[] {
  return [...document.querySelectorAll('[data-row-mark]')].map((el) => text(el))
}

/** The text of the cell of `episode` in the column `kind:rule`. */
function cell(episode: number, which: string): HTMLButtonElement {
  const mark = document.querySelector(`[data-row-mark="${sourceIdOf(episode)}"]`)
  const button = mark?.closest('tr')?.querySelector<HTMLButtonElement>(`[data-cell="${which}"]`)
  if (!button) throw new Error(`no cell ${which} of E${episode}`)
  return button
}

function cellName(episode: number, which: string): string {
  return cell(episode, which).getAttribute('aria-label') ?? ''
}

/** The element's texts, one space between two elements' texts (the template has none). */
function text(element: Element | null | undefined): string {
  if (!element) return ''
  const parts: string[] = []
  // A mark is a drawn icon: its glyph is in `data-mark`. A language is checked on its own.
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node instanceof Element) {
      if (node.classList.contains('matrix__mark')) parts.push(node.getAttribute('data-mark') ?? '')
      continue
    }
    if (node.parentElement?.closest('.matrix__mark, .rf-language-chip')) continue
    parts.push(node.textContent?.trim() ?? '')
  }
  return parts.filter(Boolean).join(' ').replaceAll(/\s+/g, ' ')
}

async function open(button: HTMLElement): Promise<HTMLElement> {
  button.click()
  await flushPromises()
  const panel = document.querySelector<HTMLElement>('.matrix-popover')
  if (!panel) throw new Error('no popover')
  return panel
}

/** The role of the popover `button` opens, and the text of the element in it that names it. */
async function popoverName(button: HTMLElement | null | undefined): Promise<string> {
  const panel = await open(button as HTMLElement)
  const title = document.getElementById(panel.getAttribute('aria-labelledby') ?? '')
  return `${panel.getAttribute('role')}: ${panel.contains(title) ? title?.textContent?.trim() : ''}`
}

// jsdom has no layout: the virtual scroller sees a window this tall, and scrolling does nothing.
let windowHeight = 720
Element.prototype.scrollTo ??= () => {}

beforeEach(() => {
  editor.target = group()
  sources.entries = animeSources()
  windowHeight = 720
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => windowHeight)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => 1200)
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body)
  vi.clearAllMocks()
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

describe('the matrix', () => {
  it('shows one row per file and one column per output track plus V and the output name', async () => {
    await mountMatrix()
    expect(rowLabels()).toEqual([
      '✓ E01',
      '✓ E02',
      '✓ E03',
      '✓ E04',
      '⚠ E05',
      '✓ E06',
      '✓ E07',
      '✓ E08',
      '✓ E09',
      '✓ E10',
      '✗ E11',
      '✓ E12',
    ])
    const headers = [...document.querySelectorAll('th')].map((th) => text(th))
    expect(headers).toEqual([
      'File',
      'Video',
      'Audio 1 jpn TrueHD→Opus 5.1',
      'Audio 2 eng DTS-HD MA→AAC 2.0',
      'Subtitles 1 eng Signs & Songs',
      'Subtitles 2 eng Full',
      'Output name',
    ])
  })

  it("shows E11's cells as 04's matrix, tracks by absolute stream index, with their messages", async () => {
    await mountMatrix()
    expect(text(cell(1, 'audio:1'))).toBe('✓ #2')
    expect(cell(1, 'audio:1').querySelector('.rf-language-chip')?.getAttribute('data-tag')).toBe(
      'eng',
    )
    expect(text(cell(5, 'subtitle:0'))).toBe('✓ #4')
    expect(text(cell(11, 'audio:1'))).toBe('✗ none no track matches')
    expect(cell(11, 'audio:1').dataset.status).toBe('missing')
    expect(text(cell(11, 'subtitle:0'))).toBe('≈ #2 matched without title')
    expect(cell(11, 'subtitle:0').getAttribute('aria-label')).toContain('Matched after relaxing')
    // The label holds the visible words in order (WCAG 2.5.3): the streams and the message apart.
    expect(cell(11, 'subtitle:0').textContent).toContain('#2 matched without title')
    expect(cellName(11, 'subtitle:0')).toContain('eng #2, matched without title')
  })

  it('gives the whole message of a cell, which may be cut, as its title and in its picker', async () => {
    await mountMatrix(withRow(animeResolution(), fixedE11()))
    const message = 'no track matches: skipped (the rule is optional)'
    expect(cell(11, 'audio:1').querySelector('.matrix__message')?.getAttribute('title')).toBe(
      message,
    )
    const panel = await open(cell(11, 'audio:1'))
    expect(panel.querySelector('[data-role="message"]')?.textContent?.trim()).toBe(message)
  })

  it("lists a cell's state in its label the way the locale writes a list", async () => {
    const wrapper = await mountMatrix()
    expect(cellName(11, 'subtitle:0')).toContain(
      'Matched after relaxing, eng #2, matched without title',
    )
    // Japanese joins a list without the English comma and space.
    ;(wrapper.vm as unknown as { $i18n: { locale: string } }).$i18n.locale = 'ja'
    await settle()
    const parts = ['Matched after relaxing', 'eng #2', 'matched without title']
    const japanese = new Intl.ListFormat('ja', { style: 'short', type: 'unit' }).format(parts)
    expect(japanese).not.toBe(parts.join(', '))
    expect(cellName(11, 'subtitle:0')).toContain(japanese)
  })

  it("names the video size in the V cell's label", async () => {
    await mountMatrix()
    const tr = document.querySelector(`[data-row-mark="${sourceIdOf(1)}"]`)?.closest('tr')
    expect(tr?.querySelector('.matrix__video')?.getAttribute('aria-label')).toBe(
      'Video, E01: Exact match, 320×180',
    )
  })

  it("shows a skipped rule after E11's fix, which says itself that the track is absent", async () => {
    await mountMatrix(withRow(animeResolution(), fixedE11()))
    expect(text(cell(11, 'audio:1'))).toBe(
      '– none no track matches: skipped (the rule is optional)',
    )
    expect(cell(11, 'audio:1').dataset.differs).toBeUndefined()
    expect(rowLabels()[10]).toBe('⚠ E11')
  })

  it('shows E05 and E11 alone with problems only', async () => {
    await mountMatrix(animeResolution(), { problemsOnly: true })
    expect(rowLabels()).toEqual(['⚠ E05', '✗ E11'])
  })

  it("sorts by a column's status from its header", async () => {
    await mountMatrix()
    const header = [...document.querySelectorAll('th')].find((th) =>
      text(th).startsWith('Subtitles 1'),
    )
    header?.click()
    await flushPromises()
    expect(rowLabels()[0]).toBe('✗ E11')
    header?.click()
    await flushPromises()
    expect(rowLabels().at(-1)).toBe('✗ E11')
  })

  it('shows a row without a job (a file that could not be read) with its error', async () => {
    const resolution = animeResolution()
    const row = resolution.rows?.[2]
    if (row === undefined) throw new Error('no row')
    row.job = null
    row.matches = []
    row.status = 'error'
    row.issues = [
      { severity: 'error', code: 'source.probe_failed', path: 'source', message: 'Unreadable' },
    ]
    await mountMatrix(resolution)
    const tr = document.querySelector(`[data-row-mark="${sourceIdOf(3)}"]`)?.closest('tr')
    expect(text(tr)).toBe('✗ E03 Unreadable')
  })
})

/** The anime season with E05's A1 taking its commentary too, and E02's A1 its English dub. */
function withExtraTracks(): BatchResolution {
  const resolution = animeResolution()
  const rows = resolution.rows ?? []
  const a1 = (episode: number) =>
    rows[episode - 1]?.matches?.find((match) => match.kind === 'audio' && match.rule === 0)
  const e05 = a1(5)
  const e02 = a1(2)
  if (!e05 || !e02) throw new Error('no A1')
  e05.streams = [1, 3]
  e02.streams = [1, 2]
  return resolution
}

describe('cells that differ from the shown file', () => {
  it('warn in the cell, name the change, and mark each track with its language', async () => {
    await mountMatrix(withExtraTracks())
    const e05 = cell(5, 'audio:0')
    expect(e05.dataset.status).toBe('exact')
    expect(e05.dataset.differs).toBe('true')
    expect(text(e05)).toBe('⚠ #1 #3 eng Commentary')
    expect(e05.querySelector('[data-sign="extra"]')).not.toBeNull()
    const chips = [...e05.querySelectorAll('.rf-language-chip')]
    expect(chips.map((chip) => chip.getAttribute('data-tag'))).toEqual(['jpn', 'eng'])
    // A screen reader hears the problem first, in the cell itself.
    expect(cellName(5, 'audio:0')).toBe(
      'Audio 1 (jpn TrueHD→Opus 5.1), E05: Differs from E01: extra track eng AC-3 2.0 ' +
        '“Commentary”, Exact match, jpn #1, eng #3. Choose the track',
    )
    // The cells that took what E01's took stay as they were.
    expect(cell(5, 'audio:1').dataset.differs).toBeUndefined()
    expect(text(cell(5, 'audio:1'))).toBe('✓ #2')
  })

  it("make an otherwise clean row a warning, shown with problems only and first in its column's sort", async () => {
    await mountMatrix(withExtraTracks(), { problemsOnly: true })
    expect(rowLabels()).toEqual(['⚠ E02', '⚠ E05', '✗ E11'])
    expect(cellName(2, 'audio:0')).toContain('Differs from E01: extra track eng DTS-HD MA 5.1')
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    await mountMatrix(withExtraTracks())
    const header = [...document.querySelectorAll('th')].find((th) => text(th).startsWith('Audio 1'))
    header?.click()
    await flushPromises()
    expect(rowLabels().slice(0, 2)).toEqual(['⚠ E02', '⚠ E05'])
  })

  it('compare with the file the editor shows, and say so in the picker', async () => {
    editor.target = group()
    editor.target.sourceId = sourceIdOf(5)
    await mountMatrix(withExtraTracks())
    expect(cell(5, 'audio:0').dataset.differs).toBeUndefined()
    expect(cellName(1, 'audio:0')).toContain('Differs from E05: no eng AC-3 2.0 “Commentary”')
    const panel = await open(cell(1, 'audio:0'))
    expect(panel.querySelector('[data-role="difference"]')?.textContent?.trim()).toBe(
      'Differs from E05: no eng AC-3 2.0 “Commentary”',
    )
  })

  it('call the columns Audio and Subtitles, with the rule beneath', async () => {
    const resolution = animeResolution()
    resolution.columns = [
      { kind: 'video', label: 'V', defaults: false },
      { kind: 'audio', rule: 0, label: 'A1 every track (defaults)', defaults: true },
      { kind: 'subtitle', rule: 0, label: 'S1 every track (defaults)', defaults: true },
      { kind: 'name', label: 'Output name', defaults: false },
    ]
    await mountMatrix(resolution)
    const headers = [...document.querySelectorAll('th')]
    expect(headers.map((th) => text(th))).toEqual([
      'File',
      'Video',
      'Audio all tracks kept',
      'Subtitles all tracks kept',
      'Output name',
    ])
    expect(headers[2]?.querySelector('[title]')?.getAttribute('title')).toContain(
      "preset's audio defaults",
    )
  })
})

describe('the candidate picker', () => {
  it('lists every track of the kind and picks one, or no track, in that file only', async () => {
    await mountMatrix()
    const panel = await open(cell(5, 'audio:1'))
    const options = [...panel.querySelectorAll<HTMLButtonElement>('[data-stream]')]
    expect(options.map((option) => text(option))).toEqual([
      '#1 · jpn · TrueHD 5.1 · Japanese',
      '#2 · eng · DTS-HD MA 5.1 · English Dub taken matches the rule',
      '#3 · eng · AC-3 2.0 · Commentary',
      'No track',
    ])
    expect(panel.querySelector('[data-role="reset"]')).toBeNull()
    options[2]?.click()
    expect(editor.pickTrack).toHaveBeenCalledExactlyOnceWith(sourceIdOf(5), 'audio', 1, 3)

    const again = await open(cell(5, 'audio:1'))
    again.querySelector<HTMLButtonElement>('[data-stream="none"]')?.click()
    expect(editor.pickTrack).toHaveBeenLastCalledWith(sourceIdOf(5), 'audio', 1, null)
    expect(editor.pickTrack).toHaveBeenCalledTimes(2)
  })

  it("marks a picked cell and offers the way back to the group's rule", async () => {
    editor.target = group(pickedOverrides())
    await mountMatrix(withRow(animeResolution(), pickedE05()))
    expect(cell(5, 'audio:1').querySelector('[data-role="picked"]')).not.toBeNull()
    expect(cell(5, 'audio:0').querySelector('[data-role="picked"]')).toBeNull()
    expect(cell(4, 'audio:1').querySelector('[data-role="picked"]')).toBeNull()
    const panel = await open(cell(5, 'audio:1'))
    panel.querySelector<HTMLButtonElement>('[data-role="reset"]')?.click()
    expect(editor.resetTrack).toHaveBeenCalledExactlyOnceWith(sourceIdOf(5), 'audio', 1)
  })

  it('says why a column compiled from the defaults has no picker', async () => {
    const resolution = animeResolution()
    for (const row of resolution.rows ?? []) {
      for (const match of row.matches ?? []) if (match.kind === 'audio') match.defaults = true
    }
    await mountMatrix(resolution)
    const panel = await open(cell(5, 'audio:1'))
    expect(panel.querySelector('[data-role="defaults"]')).not.toBeNull()
    expect(panel.querySelector('[data-stream]')).toBeNull()
  })
})

describe("a row's issues", () => {
  it("applies a fix from the row's issues, which says that it changes the group", async () => {
    await mountMatrix()
    const panel = await open(
      document.querySelector<HTMLElement>(`[data-row-mark="${sourceIdOf(11)}"]`) as HTMLElement,
    )
    expect(
      [...panel.querySelectorAll('.row-issues__issue')].map((issue) =>
        issue.getAttribute('data-code'),
      ),
    ).toEqual(['batch.track_missing', 'batch.near_match', 'batch.track_relaxed'])
    // Every file has the crop note: it is the group's, above the table, not E11's.
    expect(panel.querySelector('details')).toBeNull()
    const scope = panel.querySelector('[role="group"]')
    expect(scope?.getAttribute('data-scope')).toBe('group')
    expect(text(scope)).toMatch(/^For all 12 files: Make the rule optional/)
    panel.querySelector<HTMLButtonElement>('[data-role="fix"]')?.click()
    await settle()
    const fix = animeResolution().rows?.[10]?.issues?.find((i) => i.code === 'batch.track_missing')
      ?.fixes?.[0]
    expect(editor.applyRowFix).toHaveBeenCalledExactlyOnceWith(sourceIdOf(11), fix)
    // The popover's row changes under it: it closes, and the focus goes back to the row.
    await vi.waitFor(() => expect(document.querySelector('.matrix-popover')).toBeNull())
    expect(document.activeElement?.getAttribute('data-row-mark')).toBe(sourceIdOf(11))
  })
})

describe('issues every file has', () => {
  it('show once above the rows with their fixes for the group, not in any row', async () => {
    await mountMatrix(withSharedWarnings(animeResolution()))
    const shared = document.querySelector<HTMLElement>('[data-role="shared-issues"]')
    expect(text(shared?.querySelector('.group-issues__title'))).toBe('In most of the 12 files')
    expect(
      [...(shared?.querySelectorAll('.group-issues__issue') ?? [])].map((issue) =>
        issue.getAttribute('data-code'),
      ),
    ).toEqual(['audio.lossless_downmix', 'audio.lossless_downmix'])
    expect(
      [...(shared?.querySelectorAll('[data-role="without"]') ?? [])].map((line) => text(line)),
    ).toEqual(['Not in E11.'])
    // The files' crop is detected when the group is queued: no note says it did not run.
    expect(shared?.querySelector('details summary')).toBeNull()
    expect(document.body.textContent).not.toContain('Crop detection did not run')
    expect(rowLabels()).toEqual([
      '✓ E01',
      '✓ E02',
      '✓ E03',
      '✓ E04',
      '⚠ E05',
      '✓ E06',
      '✓ E07',
      '✓ E08',
      '✓ E09',
      '✓ E10',
      '✗ E11',
      '✓ E12',
    ])
    const scope = shared?.querySelector('[role="group"]')
    expect(text(scope)).toBe('For all 12 files: Pass TrueHD through')
    scope?.querySelector<HTMLButtonElement>('[data-role="fix"]')?.click()
    await settle()
    const fix = withSharedWarnings(animeResolution()).rows?.[0]?.issues?.find(
      (issue) => issue.path === 'audio[0].mixdown',
    )?.fixes?.[0]
    expect(editor.applyGroupFix).toHaveBeenCalledExactlyOnceWith(fix)
    expect(editor.applyRowFix).not.toHaveBeenCalled()
  })

  it('leave E05 and E11 alone with problems only', async () => {
    await mountMatrix(withSharedWarnings(animeResolution()), { problemsOnly: true })
    expect(rowLabels()).toEqual(['⚠ E05', '✗ E11'])
    expect(document.querySelector('[data-role="shared-issues"]')).not.toBeNull()
  })

  it("leave a row's popover with its own issues, and say that the shared ones are above", async () => {
    await mountMatrix(withSharedWarnings(animeResolution()))
    const panel = await open(
      document.querySelector<HTMLElement>(`[data-row-mark="${sourceIdOf(1)}"]`) as HTMLElement,
    )
    expect(text(panel.querySelector('.row-issues__none'))).toBe('No errors or warnings of its own.')
    expect(text(panel.querySelector('[data-role="shared"]'))).toBe(
      'It also has the 2 issues the group shares, shown above the table.',
    )
  })

  it("say that a fix of one file's issue changes that file only", async () => {
    const resolution = withSharedWarnings(animeResolution())
    const e01 = resolution.rows?.[0]
    const own = e01?.issues?.find((issue) => issue.path === 'audio[0].mixdown')
    if (own === undefined) throw new Error('no downmix')
    own.message = 'Audio track 1: lossless 5.1 (TrueHD) is downmixed to AAC Stereo at 96 kb/s.'
    await mountMatrix(resolution)
    expect(rowLabels()[0]).toBe('⚠ E01')
    const panel = await open(
      document.querySelector<HTMLElement>(`[data-row-mark="${sourceIdOf(1)}"]`) as HTMLElement,
    )
    const scope = panel.querySelector('[role="group"]')
    expect(scope?.getAttribute('data-scope')).toBe('file')
    expect(text(scope)).toBe('For E01 only: Pass TrueHD through')
    expect(scope?.getAttribute('aria-labelledby')).toBeTruthy()
    scope?.querySelector<HTMLButtonElement>('[data-role="fix"]')?.click()
    await settle()
    expect(editor.applyRowFix).toHaveBeenCalledExactlyOnceWith(sourceIdOf(1), own.fixes?.[0])
  })
})

describe('a row whose first problem has no fix', () => {
  it('gives the first fix of a later problem the focus', async () => {
    const resolution = animeResolution()
    const problems = (resolution.rows?.[10]?.issues ?? []).filter((i) => i.severity !== 'info')
    const fixes = problems.find((issue) => (issue.fixes ?? []).length > 0)?.fixes ?? []
    for (const issue of problems) issue.fixes = []
    const last = problems.at(-1)
    if (problems.length < 2 || last === undefined || fixes.length === 0) throw new Error('no E11')
    last.fixes = fixes
    await mountMatrix(resolution)
    const panel = await open(
      document.querySelector<HTMLElement>(`[data-row-mark="${sourceIdOf(11)}"]`) as HTMLElement,
    )
    const buttons = [...panel.querySelectorAll<HTMLButtonElement>('[data-role="fix"]')]
    expect(buttons.length).toBeGreaterThan(0)
    expect(document.activeElement).toBe(buttons[0])
  })
})

describe("a row's issues without a fix", () => {
  it('moves the focus onto the folded notes, the one control of the popover', async () => {
    const resolution = animeResolution()
    const e11 = resolution.rows?.[10]
    if (e11 === undefined) throw new Error('no E11')
    for (const issue of e11.issues ?? []) issue.fixes = []
    e11.issues?.push({
      severity: 'info',
      code: 'audio.samplerate_unsupported',
      path: 'audio[0].samplerate',
      message: 'Opus has no 44100 Hz: audio track 1 is written at 48000 Hz.',
    })
    await mountMatrix(resolution)
    const panel = await open(
      document.querySelector<HTMLElement>(`[data-row-mark="${sourceIdOf(11)}"]`) as HTMLElement,
    )
    expect(panel.querySelector('[data-role="fix"]')).toBeNull()
    expect(document.activeElement).toBe(panel.querySelector('summary'))
    // Tab past the notes lands on the focus trap's sentinel, which sends the focus round.
    const sentinels = panel.querySelectorAll<HTMLElement>('[data-p-hidden-focusable="true"]')
    expect(sentinels.length).toBe(2)
    sentinels[1]?.focus()
    expect(document.activeElement).toBe(panel.querySelector('summary'))
  })
})

describe('focus across resolutions', () => {
  it('moves the focus into an opened popover, and Escape on the cell closes only it', async () => {
    await mountMatrix()
    const panel = await open(cell(5, 'audio:1'))
    expect(panel.contains(document.activeElement)).toBe(true)
    cell(5, 'audio:1').focus()
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    cell(5, 'audio:1').dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
    // The popover goes after its leave transition, a few animation frames later.
    await vi.waitFor(() => expect(document.querySelector('.matrix-popover')).toBeNull())
  })

  it('shows another cell in the open popover, with the focus in it', async () => {
    await mountMatrix()
    await open(cell(5, 'audio:1'))
    const panel = await open(cell(11, 'subtitle:0'))
    await settle()
    expect(panel.querySelector('.candidate-picker')?.getAttribute('data-column')).toBe(
      'S1 eng Signs & Songs',
    )
    expect(panel.contains(document.activeElement)).toBe(true)
  })

  it('keeps the focus on its cell when a new resolution renders the cells anew', async () => {
    const wrapper = await mountMatrix()
    const before = cell(5, 'audio:1')
    before.focus()
    await wrapper.setProps({ resolution: withRow(animeResolution(), pickedE05()) })
    await settle()
    expect(cell(5, 'audio:1')).not.toBe(before)
    expect(document.activeElement).toBe(cell(5, 'audio:1'))
  })
})

function nameCell(episode: number): HTMLElement {
  const mark = document.querySelector(`[data-row-mark="${sourceIdOf(episode)}"]`)
  const name = mark?.closest('tr')?.querySelector<HTMLElement>('.matrix__name')
  if (!name) throw new Error('no name cell')
  return name
}

describe('the naming column', () => {
  it("shows each file's output name, name source and parsed fields", async () => {
    await mountMatrix()
    expect(text(nameCell(1))).toBe(
      'Anime.Show.S01E01.Pilot.mkv File name {name} Anime.Show {season} 1 {episode} 1 {sub_title} Pilot',
    )
    mounted.splice(0).forEach((wrapper) => wrapper.unmount())
    await mountMatrix(withRow(animeResolution(), pickedE05()))
    expect(text(nameCell(5))).toContain('Anime.Show.S01E05.Echoes Remastered.mkv')
  })

  it('keeps the parsed fields to the row in use, unless one stands out', async () => {
    await mountMatrix(withRow(animeResolution(), pickedE05()))
    const naming = (episode: number) => nameCell(episode).querySelector('.matrix__naming')
    expect(naming(1)?.hasAttribute('data-shown')).toBe(false)
    // E05's sub title is corrected by hand.
    expect(naming(5)?.hasAttribute('data-shown')).toBe(true)
    expect(
      [...(naming(5)?.querySelectorAll('[data-notable]') ?? [])].map((field) =>
        field.getAttribute('data-field'),
      ),
    ).toEqual(['sub_title'])
    // The name popover's row shows its fields while it is open.
    await open(nameCell(2).querySelector<HTMLElement>('[data-role="edit-name"]') as HTMLElement)
    expect(naming(2)?.hasAttribute('data-shown')).toBe(true)
  })

  it('edits a field of one file once; clearing a correction takes the parsed value again', async () => {
    await mountMatrix(withRow(animeResolution(), pickedE05()))
    const panel = await open(
      nameCell(5).querySelector<HTMLElement>('[data-role="edit-name"]') as HTMLElement,
    )
    const episode = panel.querySelector<HTMLInputElement>('[data-field="episode"]')
    if (!episode) throw new Error('no field')
    episode.value = '6'
    episode.dispatchEvent(new Event('input'))
    episode.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    episode.dispatchEvent(new Event('blur'))
    expect(editor.setNameField).toHaveBeenCalledExactlyOnceWith(sourceIdOf(5), 'episode', '6')

    const subTitle = panel.querySelector<HTMLInputElement>('[data-field="sub_title"]')
    if (!subTitle) throw new Error('no field')
    subTitle.value = ''
    subTitle.dispatchEvent(new Event('input'))
    subTitle.dispatchEvent(new Event('blur'))
    expect(editor.setNameField).toHaveBeenLastCalledWith(sourceIdOf(5), 'sub_title', null)

    const name = panel.querySelector<HTMLInputElement>('[data-field="name"]')
    if (!name) throw new Error('no field')
    name.value = ''
    name.dispatchEvent(new Event('input'))
    name.dispatchEvent(new Event('blur'))
    expect(editor.setNameField).toHaveBeenCalledTimes(2)
  })
})

describe('keyboard and size', () => {
  it('renders only the rows near the window', async () => {
    windowHeight = 120
    await mountMatrix()
    expect(rowLabels().length).toBeGreaterThan(0)
    expect(rowLabels().length).toBeLessThan(12)
  })

  it('makes every cell with an action a button', async () => {
    await mountMatrix()
    const tr = document.querySelector(`[data-row-mark="${sourceIdOf(11)}"]`)?.closest('tr')
    const buttons = [...(tr?.querySelectorAll('button') ?? [])]
    // The row's issues, four track cells and the name fields.
    expect(buttons).toHaveLength(6)
    expect(buttons.every((button) => button.tabIndex === 0 && !button.disabled)).toBe(true)
  })

  it('gives the first row the first focus when no row is asked for', async () => {
    await mountMatrix()
    const marks = [...document.querySelectorAll('[data-row-mark]')]
    expect(marks.filter((mark) => mark.hasAttribute('autofocus'))).toEqual([marks[0]])
  })

  it('names each popover by its title', async () => {
    await mountMatrix()
    const row = cell(11, 'audio:1').closest('tr')
    expect(await popoverName(cell(11, 'audio:1'))).toBe(
      'dialog: Audio 2 (eng DTS-HD MA→AAC 2.0) in E11',
    )
    expect(await popoverName(row?.querySelector<HTMLElement>('[data-row-mark]'))).toBe(
      'dialog: E11',
    )
    expect(await popoverName(row?.querySelector<HTMLElement>('[data-role="edit-name"]'))).toBe(
      'dialog: Name fields of E11',
    )
  })

  it('focuses the row asked for', async () => {
    await mountMatrix(animeResolution(), { focus: sourceIdOf(11) })
    await flushPromises()
    expect(document.activeElement?.getAttribute('data-row-mark')).toBe(sourceIdOf(11))
  })
})
