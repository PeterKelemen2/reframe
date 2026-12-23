import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { BatchResolution, MediaSource, TrackMatch } from '@/api/types'
import { languages } from '@/components/language/testing'
import { previewServer } from '@/components/preview/testing'
import { chaptersSource } from '@/components/range/testing'
import { mountShell } from '@/components/shell/testing'
import { sampleDefinitions } from '@/components/summary/testing'
import { type EditorTarget, useEditorStore } from '@/stores/editor'
import { usePreviewStore } from '@/stores/preview'
import { useSourcesStore } from '@/stores/sources'
import { useSystemStore } from '@/stores/system'
import { useUiStore } from '@/stores/ui'

import ProgrammeStrip from './ProgrammeStrip.vue'

const mounted: VueWrapper[] = []

afterEach(() => {
  vi.restoreAllMocks()
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  localStorage.removeItem('reframe.workspace.stripFolded')
})

async function strip(source: MediaSource = chaptersSource(), props: Record<string, unknown> = {}) {
  previewServer()
  const { wrapper } = await mountShell(ProgrammeStrip, {
    props,
    setup() {
      useSystemStore().definitions = sampleDefinitions()
      useSystemStore().languages = languages()
      useSourcesStore().entries = [{ id: 'movie', path: '/media/chapters.mkv', source }]
    },
  })
  mounted.push(wrapper)
  const editor = useEditorStore()
  await editor.open('movie')
  await flushPromises()
  return { wrapper, editor, preview: usePreviewStore(), ui: useUiStore() }
}

function member(episode: number) {
  return { path: `/media/e0${episode}.mkv`, season: 1, episode }
}

/** The text a lane's `aria-describedby` points to. */
function description(element: Element): string {
  const id = element.getAttribute('aria-describedby') ?? ''
  return document.getElementById(id)?.textContent?.trim() ?? ''
}

function press(target: Element, key: string): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

describe('the programme strip', () => {
  it('shows the programme, its chapters and one lane per output track', async () => {
    const { wrapper } = await strip()
    expect(wrapper.get('h3').text()).toBe('Programme')
    expect(wrapper.get('[data-field="programme-facts"]').text()).toBe(
      '0:00.0–0:05.0 · 4 chapters · 4 lanes',
    )
    expect(wrapper.findAll('[data-field="chapter"]').map((chapter) => chapter.text())).toEqual([
      '1',
      '2',
      '3',
      '4',
    ])
    expect(wrapper.findAll('[data-field="lane"]').map((lane) => lane.text())).toEqual([
      'A1 ja',
      'A2 en',
      'A3 en comm.',
      'S1 en',
    ])
    const bars = wrapper.findAll('[data-field="bar"]')
    expect(bars.map((bar) => bar.classes('is-pale'))).toEqual([false, false, true, false])
    expect(bars[0]!.attributes('style')).toContain('--lane-color: var(--rf-lang-')
    expect(wrapper.findAll('[data-field="tick"]').length).toBeGreaterThan(1)
  })

  it('tells a screen reader every lane in words', async () => {
    const { wrapper } = await strip()
    const text = wrapper.get('[data-field="programme-text"]').text()
    expect(text).toContain('Programme 0:00.0 to 0:05.0, range Whole source.')
    expect(text).toContain('4 chapters')
    expect(text).toContain('Audio 2, English, AAC Stereo, whole programme')
    expect(text).toContain('Audio 3, English, AAC Stereo, commentary, whole programme')
    const lane = wrapper.get('[data-path="subtitles[0]"]')
    expect(lane.text()).toBe('S1 en')
    expect(description(lane.element)).toBe('Subtitles 1, English, SRT, whole programme')
  })

  it("names a lane's role in its label and its words, and breaks the bar of forced events only", async () => {
    const { wrapper, editor } = await strip()
    editor.set('/subtitles/0/metadata/hearing_impaired', true)
    editor.set('/subtitles/0/forced_only', true)
    await flushPromises()
    const lane = wrapper.get('[data-path="subtitles[0]"]')
    expect(lane.get('[data-field="lane-role"]').text()).toBe('SDH')
    expect(lane.attributes('title')).toMatch(/ · SDH$/)
    expect(lane.get('[data-field="bar"]').classes()).toContain('is-sparse')
    expect(description(lane.element)).toBe(
      'Subtitles 1, English, SRT, SDH, forced only, whole programme',
    )
    expect(wrapper.text()).toContain('dashed = forced events only')
  })

  it("names the files of the group that lack a lane's track, beside the lane", async () => {
    const { wrapper, editor } = await strip()
    const job = editor.job!
    const streams = (job.audio ?? []).map((track) => track.source_stream)
    const matches = (missing: number | null): TrackMatch[] =>
      streams.map((stream, rule) => ({
        kind: 'audio',
        rule,
        status: rule === missing ? 'missing' : 'exact',
        streams: rule === missing ? [] : [stream],
        message: '',
      })) as TrackMatch[]
    editor.target = {
      kind: 'group',
      groupId: 'g',
      sourceId: 'movie',
      job,
      overrides: {},
    } as unknown as EditorTarget
    editor.resolution = {
      group: { members: [member(1), member(2), member(3)] },
      columns: streams.map((_, rule) => ({ kind: 'audio', rule, label: '', defaults: false })),
      rows: [
        { path: '/media/chapters.mkv', job, matches: matches(null), status: 'ok' },
        { path: '/media/e02.mkv', job, matches: matches(1), status: 'error' },
        { path: '/media/e03.mkv', job, matches: matches(1), status: 'error' },
      ],
    } as unknown as BatchResolution
    await flushPromises()
    expect(wrapper.classes()).toContain('programme-strip--gaps')
    const gap = wrapper.get('[data-path="audio[1]"] [data-field="lane-gaps"]')
    expect(gap.get('.programme-strip__gap-text').text()).toBe('not in E02 E03')
    // A narrow strip shows the short mark instead, and the legend says what it means.
    expect(gap.get('[data-field="lane-gap-mark"]').text()).toBe('−2')
    expect(wrapper.get('.programme-strip__gap-key').text()).toBe('−2 = not in E02 E03')
    expect(wrapper.get('[data-path="audio[1]"]').attributes('title')).toMatch(
      /\. Not in E02 and E03\.$/,
    )
    expect(wrapper.find('[data-path="audio[0]"] [data-field="lane-gaps"]').exists()).toBe(false)
    expect(description(wrapper.get('[data-path="audio[1]"]').element)).toMatch(
      /whole programme\. Not in E02 and E03\.$/,
    )
  })

  it('shades the range and dims the chapters outside it', async () => {
    const { wrapper, editor } = await strip()
    editor.setRange({ kind: 'chapters', start: 2, end: 3 })
    await flushPromises()
    const range = wrapper.get('[data-layer="range"]').attributes('style')
    expect(range).toMatch(/left: 19\.9\d*%/)
    expect(wrapper.findAll('[data-field="chapter"]').map((c) => c.classes('is-outside'))).toEqual([
      true,
      false,
      false,
      true,
    ])
    expect(wrapper.get('[data-field="bar"]').attributes('style')).toMatch(/left: 19\.9\d*%/)
    expect(description(wrapper.get('[data-path="audio[0]"]').element)).toContain('0:01.0 to 0:04.0')
  })

  it('marks the lane of the track the editor shows, while its tab is open', async () => {
    const { wrapper, ui } = await strip()
    const current = () =>
      wrapper
        .findAll('[data-field="lane"][aria-current="true"]')
        .map((lane) => lane.attributes('data-path'))
    expect(current()).toEqual([])
    ui.reveal('audio[1].name')
    await flushPromises()
    expect(current()).toEqual(['audio[1]'])
    expect(wrapper.get('[data-path="audio[1]"]').classes()).toContain('is-current')
    ui.activeTab = 'summary'
    await flushPromises()
    expect(current()).toEqual([])
  })

  it('focuses the track of a lane', async () => {
    const { wrapper, ui } = await strip()
    await wrapper.get('[data-path="audio[1]"]').trigger('click')
    expect(ui.activeTab).toBe('audio')
    expect(ui.revealed?.path).toBe('audio[1]')
    await wrapper.get('[data-path="subtitles[0]"]').trigger('click')
    expect(ui.activeTab).toBe('subtitles')
    expect(ui.revealed?.path).toBe('subtitles[0]')
  })

  it('is one Tab stop for the lanes, which the arrow keys move through', async () => {
    const { wrapper } = await strip()
    const lanes = () =>
      wrapper.findAll<HTMLButtonElement>('[data-field="lane"]').map((lane) => lane.element)
    expect(lanes().map((lane) => lane.tabIndex)).toEqual([0, -1, -1, -1])
    press(lanes()[0]!, 'ArrowDown')
    await flushPromises()
    expect(document.activeElement).toBe(lanes()[1])
    expect(lanes().map((lane) => lane.tabIndex)).toEqual([-1, 0, -1, -1])
    press(lanes()[1]!, 'End')
    await flushPromises()
    expect(document.activeElement).toBe(lanes()[3])
    press(lanes()[3]!, 'ArrowUp')
    await flushPromises()
    expect(document.activeElement).toBe(lanes()[2])
  })

  it('moves the preview to a sampled frame, by click and by the arrow keys', async () => {
    const { wrapper, preview } = await strip()
    const dots = () => wrapper.findAll<HTMLButtonElement>('[data-field="frame-dot"]')
    expect(dots()).toHaveLength(10)
    expect(dots()[0]!.attributes('aria-current')).toBe('true')
    await dots()[3]!.trigger('click')
    expect(preview.index).toBe(3)
    expect(dots()[3]!.classes('is-current')).toBe(true)
    expect(
      dots()
        .map((dot) => dot.element.tabIndex)
        .indexOf(0),
    ).toBe(3)
    expect(wrapper.get('[data-field="playhead"]').text()).toBe('0:01.4')
    expect(dots()[3]!.attributes('aria-label')).toBe('Frame 4 of 10 at 0:01.4')
    expect(wrapper.get('[data-row="frames"] [role="group"]').attributes('aria-label')).toBe(
      'Sampled frames',
    )

    press(dots()[3]!.element, 'ArrowRight')
    await flushPromises()
    expect(preview.index).toBe(4)
    expect(document.activeElement).toBe(dots()[4]!.element)
    press(dots()[4]!.element, 'Home')
    await flushPromises()
    expect(preview.index).toBe(0)
  })

  it.each([
    ['at its time', 5.021, 5],
    ['in order without a length', null, 4],
  ])('moves to the frame next to a finger: %s', async (_name, duration, nearest) => {
    const source = chaptersSource()
    source.container = { ...source.container, duration }
    const { wrapper, preview } = await strip(source)
    const row = wrapper.get('[data-row="frames"] [role="group"]').element
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue({ left: 100, width: 200 } as DOMRect)
    const send = (type: string, clientX: number, clientY: number, pointerType = 'touch') => {
      const event = new MouseEvent(type, { clientX, clientY, bubbles: true })
      Object.defineProperties(event, {
        pointerId: { value: 1 },
        pointerType: { value: pointerType },
      })
      row.dispatchEvent(event)
    }
    const tap = (pointerType: string) => {
      send('pointerdown', 190, 10, pointerType)
      send('pointerup', 190, 10, pointerType)
      // WebKit calls every click a mouse's.
      send('click', 190, 10, 'mouse')
    }
    tap('mouse')
    expect(preview.index).toBe(0)
    tap('touch')
    expect(preview.index).toBe(nearest)
    // Up and down is the page's.
    send('pointerdown', 190, 10)
    send('pointermove', 200, 60)
    send('pointercancel', 200, 60)
    expect(preview.index).toBe(nearest)
    send('pointerdown', 190, 10)
    send('pointermove', 100, 20)
    expect(preview.index).toBe(0)
  })

  it('makes the lanes thinner and lets them scroll when there are many', async () => {
    const { wrapper, editor } = await strip()
    const track = editor.job!.audio![0]!
    editor.set(
      '/audio',
      Array.from({ length: 9 }, () => structuredClone(track)),
    )
    await flushPromises()
    expect(wrapper.findAll('[data-field="lane"]')).toHaveLength(10)
    expect(wrapper.classes()).toContain('programme-strip--compact')
  })

  it('says when the source gives no length, and still lists the lanes and picks the frames', async () => {
    const source = chaptersSource()
    source.container = { ...source.container, duration: null }
    source.video = [{ ...source.video![0]!, duration: null }]
    const { wrapper } = await strip(source)
    expect(wrapper.find('[data-state="unknown"]').exists()).toBe(true)
    expect(wrapper.find('[data-row="ruler"]').exists()).toBe(false)
    expect(wrapper.find('[data-row="chapters"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-field="lane"]')).toHaveLength(4)
    expect(wrapper.get('[data-field="bar"]').attributes('style')).toContain('width: 100%')
    const dots = wrapper.findAll('[data-field="frame-dot"]')
    expect(dots).toHaveLength(10)
    expect(dots[0]!.attributes('style')).toContain('left: 5%')
    expect(dots[9]!.attributes('style')).toContain('left: 95%')
  })

  it("puts the playhead's time on the ruler, and hides the tick labels it would cover", async () => {
    // jsdom lays nothing out: the flag is 50px wide at the playhead, a label 30px at its tick.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const left = Number.parseFloat((this as HTMLElement).style.left || '0') * 4
      const width = this.getAttribute('data-field') === 'playhead' ? 50 : 30
      return { left, right: left + width, top: 0, bottom: 14, width, height: 14 } as DOMRect
    })
    const { wrapper, preview } = await strip()
    const flag = wrapper.get('[data-field="playhead"]')
    expect(flag.element.closest('.programme-strip__front')).not.toBeNull()
    expect(wrapper.find('.programme-strip__foot').exists()).toBe(false)
    const hidden = () =>
      wrapper
        .findAll('[data-field="tick"]')
        .filter((tick) => tick.classes('is-covered'))
        .map((tick) => tick.text())
    expect(hidden()).toEqual(['0:00'])
    preview.select(9)
    await flushPromises()
    expect(flag.text()).toBe('0:03.8')
    expect(hidden()).toEqual(['0:04'])
  })

  it('is a second-level heading when docked in the editor column', async () => {
    const { wrapper } = await strip(chaptersSource(), { docked: true })
    expect(wrapper.get('h2').text()).toBe('Programme')
    expect(wrapper.attributes('data-docked')).toBe('true')
  })
})

describe('the docked programme strip', () => {
  it('keeps the legend in its header row and the playhead time on the ruler', async () => {
    const { wrapper } = await strip(chaptersSource(), { docked: true })
    const header = wrapper.get('.programme-strip__header')
    expect(header.find('[aria-label="Legend"]').exists()).toBe(true)
    expect(wrapper.findAll('[aria-label="Legend"]')).toHaveLength(1)
    expect(wrapper.find('.programme-strip__foot').exists()).toBe(false)
    expect(wrapper.get('.programme-strip__front [data-field="playhead"]').text()).toMatch(
      /^0:00\.\d$/,
    )
    expect(wrapper.findAll('[data-field="frame-dot"]')).toHaveLength(10)
  })

  it('has a button for each lane, one Tab stop that the arrow keys move through', async () => {
    const { wrapper, ui } = await strip(chaptersSource(), { docked: true })
    const lanes = () =>
      wrapper.findAll<HTMLButtonElement>('[data-field="lane"]').map((lane) => lane.element)
    expect(wrapper.get('[data-row="lanes"]').attributes('role')).toBe('group')
    expect(lanes().map((lane) => lane.tagName)).toEqual(['BUTTON', 'BUTTON', 'BUTTON', 'BUTTON'])
    expect(lanes().map((lane) => lane.tabIndex)).toEqual([0, -1, -1, -1])
    press(lanes()[0]!, 'End')
    await flushPromises()
    expect(document.activeElement).toBe(lanes()[3])
    expect(description(lanes()[3]!)).toContain('Subtitles 1')
    await wrapper.findAll('[data-field="lane"]')[1]!.trigger('click')
    expect(ui.revealed?.path).toBe('audio[1]')
  })

  it('moves its Tab stop to the first lane of the open track tab', async () => {
    const { wrapper, ui } = await strip(chaptersSource(), { docked: true })
    const stops = () =>
      wrapper.findAll<HTMLButtonElement>('[data-field="lane"]').map((lane) => lane.element.tabIndex)
    ui.activeTab = 'subtitles'
    await flushPromises()
    expect(stops()).toEqual([-1, -1, -1, 0])
    ui.activeTab = 'audio'
    await flushPromises()
    expect(stops()).toEqual([0, -1, -1, -1])
  })

  it('folds to its header row, and remembers it', async () => {
    const { wrapper } = await strip(chaptersSource(), { docked: true })
    const toggle = wrapper.get('[data-action="fold-strip"]')
    const body = () => wrapper.get('.programme-strip__body').element as HTMLElement
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(toggle.attributes('aria-controls')).toBe(body().id)
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(body().style.display).toBe('none')
    expect(wrapper.get('[data-field="programme-facts"]').isVisible()).toBe(true)
    expect(localStorage.getItem('reframe.workspace.stripFolded')).toBe('true')

    const again = await strip(chaptersSource(), { docked: true })
    expect(again.wrapper.get('[data-action="fold-strip"]').attributes('aria-expanded')).toBe(
      'false',
    )
  })

  it('makes the lanes marks, not buttons, where no editor is beside it', async () => {
    const { wrapper, ui } = await strip(chaptersSource(), { passive: true })
    const lanes = wrapper.findAll('[data-field="lane"]')
    expect(lanes.map((lane) => lane.element.tagName)).toEqual(['SPAN', 'SPAN', 'SPAN', 'SPAN'])
    expect(lanes.every((lane) => lane.attributes('tabindex') === undefined)).toBe(true)
    await lanes[1]!.trigger('click')
    press(lanes[1]!.element, 'ArrowDown')
    expect(ui.revealed).toBeNull()
    expect(wrapper.findAll('[data-field="frame-dot"]')).toHaveLength(10)
  })

  it('starts folded where it adds nothing, until the user opens or folds it', async () => {
    const { wrapper } = await strip(chaptersSource(), { docked: true, foldedAtFirst: true })
    const toggle = wrapper.get('[data-action="fold-strip"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(localStorage.getItem('reframe.workspace.stripFolded')).toBeNull()
    await toggle.trigger('click')
    expect(toggle.attributes('aria-expanded')).toBe('true')
    expect(localStorage.getItem('reframe.workspace.stripFolded')).toBe('false')

    // The choice made wins on every tab.
    const again = await strip(chaptersSource(), { docked: true, foldedAtFirst: true })
    expect(again.wrapper.get('[data-action="fold-strip"]').attributes('aria-expanded')).toBe('true')
  })

  it('does not fold in the preview column', async () => {
    localStorage.setItem('reframe.workspace.stripFolded', 'true')
    const { wrapper } = await strip()
    expect(wrapper.find('[data-action="fold-strip"]').exists()).toBe(false)
    expect((wrapper.get('.programme-strip__body').element as HTMLElement).style.display).toBe('')
  })
})
