import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { GroupScope } from '@/stores/editor'
import { templateOfPreset } from '@/stores/presets'
import { samplePreset } from '@/editor/testing/samples'
import { platform } from '@/platform'
import { useDefaultsStore } from '@/stores/defaults'

import { mountEditor, prepareDom, unmountAll } from './editorTesting'
import OutputTrackList from './OutputTrackList.vue'

beforeAll(prepareDom)
afterEach(unmountAll)

/** The subtitle list of the open job, then the job shown as file `src` of group `g1`. */
async function mountInGroup(scope: GroupScope) {
  const mounted = await mountEditor(OutputTrackList, { props: { list: 'subtitles' } })
  const { editor } = mounted
  editor.target = {
    kind: 'group',
    groupId: 'g1',
    sourceId: 'src',
    job: editor.job!,
    template: templateOfPreset(samplePreset()),
    presetId: null,
    overrides: {},
    scope,
  }
  await flushPromises()
  return mounted
}

const button = (action: string) =>
  document.querySelector<HTMLButtonElement>(`.output-tracks [data-action="${action}"]`)!

/** The More menu's item of `action`, with the menu open. */
async function moreItem(action: string): Promise<HTMLElement> {
  button('more').click()
  await flushPromises()
  return document.querySelector<HTMLElement>(`[role="menuitem"][data-action="${action}"]`)!
}

/** The visible text that describes a control, as a screen reader reads it. */
function description(control: Element): string {
  return (control.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent?.trim() ?? '')
    .join(' ')
}

const rowButtons = () =>
  [...document.querySelectorAll<HTMLButtonElement>('.track-row__buttons button')].map(
    (found) => found.disabled,
  )

describe('the output track list in a group', () => {
  it("opens the group's defaults, offers adding tracks, and no preset reload or external file", async () => {
    await mountInGroup('group')
    const open = vi.spyOn(useDefaultsStore(), 'open').mockResolvedValue()
    expect((await moreItem('reload')).getAttribute('aria-disabled')).toBe('true')
    const defaults = document.querySelector('[role="menuitem"][data-action="defaults"]')
    defaults!.querySelector<HTMLElement>('.p-menu-item-content')!.click()
    expect(open).toHaveBeenCalledWith('subtitles', { kind: 'group', groupId: 'g1' })
    expect(button('add').disabled).toBe(false)
    // Off, yet focusable, so a keyboard user hears why; a click does nothing.
    const external = button('add-external')
    expect(external.disabled).toBe(false)
    expect(external.getAttribute('aria-disabled')).toBe('true')
    const pick = vi.spyOn(platform, 'pickFiles')
    external.click()
    expect(pick).not.toHaveBeenCalled()
    expect(document.querySelector('[data-role="file-scope"]')).toBeNull()
  })

  it('says why Reload from preset rules and Add external subtitle are off, in text the controls point to', async () => {
    await mountInGroup('group')
    const reload = await moreItem('reload')
    // The reason is in the item, under its label, not a line of the list; the item is named by
    // its text, so the name holds both.
    expect(reload.getAttribute('aria-label')).toBeNull()
    expect(reload.textContent).toContain('Reload from preset rules')
    expect(reload.textContent).toContain('Not available in a group')
    const defaults = document.querySelector('[role="menuitem"][data-action="defaults"]')
    expect(defaults?.getAttribute('aria-label')).toBe('Defaults…')
    expect(document.querySelector('.output-tracks [data-role="group"]')).toBeNull()
    expect(description(button('add-external'))).toContain('belongs to one video')
  })

  it('puts Select all in the header row, beside the list actions', async () => {
    await mountEditor(OutputTrackList, { props: { list: 'audio' } })
    const header = document.querySelector('.output-tracks .rf-section__header')!
    expect(header.querySelector('[data-role="selection"] [data-select="all"]')).not.toBeNull()
    expect(header.querySelector('[data-role="selection"] label')?.textContent).toBe('Select all')
  })

  it('in scope group moves and removes tracks', async () => {
    await mountInGroup('group')
    expect(rowButtons()).toContain(false)
  })

  it('in scope file offers no adding or reordering, and points to the matrix', async () => {
    const { wrapper } = await mountInGroup('file')
    expect(button('add').disabled).toBe(true)
    expect(wrapper.find('.output-tracks__handle').exists()).toBe(false)
    expect(wrapper.get('[data-role="file-scope"]').text()).toContain('pick it in the matrix')
    expect(description(button('add'))).toContain('pick it in the matrix')
  })

  it('in scope file moves and removes no track, and says why', async () => {
    await mountInGroup('file')
    expect(rowButtons().length).toBeGreaterThan(0)
    expect(rowButtons()).not.toContain(false)
    const buttons = document.querySelector('.track-row__buttons')!
    expect(description(buttons.querySelector('[data-action="remove"]')!)).toContain(
      'pick it in the matrix',
    )
  })
})
