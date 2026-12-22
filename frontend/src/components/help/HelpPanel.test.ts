import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import { mountShell } from '@/components/shell/testing'
import { platform } from '@/platform'
import { useHelpStore } from '@/stores/help'
import { useToastStore } from '@/stores/toasts'

import * as content from './content'
import HelpPanel from './HelpPanel.vue'
import { createHelpSearch } from './search'

const PAGES = [
  {
    id: 'start',
    title: 'Quick start',
    group: 'Basics',
    html:
      '<h3 data-anchor="quick-start" tabindex="-1">Quick start</h3>' +
      '<a href="#help/ffmpeg/docker" data-help-page="ffmpeg" data-help-anchor="docker">Docker</a>' +
      '<a href="https://github.com/x" data-help-external>Web</a>',
  },
  {
    id: 'ffmpeg',
    title: 'Getting FFmpeg',
    group: 'Set-up',
    html:
      '<h3 data-anchor="getting-ffmpeg" tabindex="-1">Getting FFmpeg</h3>' +
      '<h4 data-anchor="docker" tabindex="-1">Docker</h4>',
  },
]
const SECTIONS = [
  { id: 'start#', page: 'start', anchor: '', title: 'Quick start', heading: '', text: 'Open it.' },
  {
    id: 'ffmpeg#docker',
    page: 'ffmpeg',
    anchor: 'docker',
    title: 'Getting FFmpeg',
    heading: 'Docker',
    text: 'Open the image.',
  },
]

const mounted: { unmount(): void }[] = []

beforeEach(() => {
  vi.spyOn(content, 'loadHelp').mockResolvedValue({
    pages: PAGES,
    search: createHelpSearch(SECTIONS),
  })
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)
const el = <T extends HTMLElement = HTMLElement>(selector: string) => {
  const found = find<T>(selector)
  if (found === null) throw new Error(`no ${selector}`)
  return found
}
const title = () => find('.help-panel__article h3')?.textContent

async function mountPanel() {
  const { wrapper } = await mountShell(HelpPanel)
  mounted.push(wrapper)
  return useHelpStore()
}

async function openPanel() {
  const help = await mountPanel()
  help.show()
  await flushPromises()
  return help
}

async function type(query: string): Promise<void> {
  const input = el<HTMLInputElement>('.help-panel input')
  input.value = query
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
}

function press(key: string, target: Element = document.activeElement!): void {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }),
  )
}

describe('the Help panel', () => {
  it('loads nothing before it opens, then shows the first page and every page by group', async () => {
    const help = await mountPanel()
    expect(content.loadHelp).not.toHaveBeenCalled()
    help.show()
    await flushPromises()
    expect(title()).toBe('Quick start')
    expect([...document.querySelectorAll('.help-panel__group')].map((e) => e.textContent)).toEqual([
      'Basics',
      'Set-up',
    ])
    expect(el('[aria-current="page"]').dataset.page).toBe('start')
    expect(document.activeElement).toBe(el('.help-panel input'))
  })

  it('follows a link to a heading of another page, and goes back', async () => {
    await openPanel()
    expect(el<HTMLButtonElement>('[data-action="back"]').disabled).toBe(true)
    el('[data-help-page]').click()
    await flushPromises()
    expect(title()).toBe('Getting FFmpeg')
    expect(document.activeElement?.textContent).toBe('Docker')
    el('[data-action="back"]').click()
    await flushPromises()
    expect(title()).toBe('Quick start')
    expect(document.activeElement?.textContent).toBe('Quick start')
  })

  it('opens the first result with Enter, at its heading', async () => {
    const help = await openPanel()
    await type('docker')
    expect(document.querySelectorAll('.help-panel__result')).toHaveLength(1)
    press('Enter')
    await flushPromises()
    expect(help.query).toBe('')
    expect(title()).toBe('Getting FFmpeg')
    expect(document.activeElement?.textContent).toBe('Docker')
  })

  it('goes through the results with the arrow keys', async () => {
    await openPanel()
    await type('open')
    const results = [...document.querySelectorAll('.help-panel__result')]
    expect(results).toHaveLength(2)
    press('ArrowDown')
    expect(document.activeElement).toBe(results[0])
    press('ArrowDown')
    press('ArrowDown')
    expect(document.activeElement).toBe(results[1])
    press('ArrowUp')
    press('ArrowUp')
    expect(document.activeElement).toBe(el('.help-panel input'))
  })

  it('says when nothing matches; Escape then clears the search, and closes only after that', async () => {
    const help = await openPanel()
    await type('zzzz')
    expect(el('[data-state="no-results"]').textContent).toContain('zzzz')
    press('Escape')
    await nextTick()
    expect(help.query).toBe('')
    expect(help.open).toBe(true)
    press('Escape')
    expect(help.open).toBe(false)
  })

  it('opens an external link in the browser, and says when that fails', async () => {
    const open = vi.spyOn(platform, 'openExternal').mockResolvedValueOnce()
    await openPanel()
    el('[data-help-external]').click()
    await flushPromises()
    expect(open).toHaveBeenCalledWith('https://github.com/x')
    expect(useToastStore().items).toEqual([])

    vi.spyOn(console, 'error').mockImplementation(() => {})
    open.mockRejectedValueOnce(new Error('refused'))
    el('[data-help-external]').click()
    await flushPromises()
    expect(useToastStore().items).toMatchObject([{ severity: 'error' }])
  })

  it('keeps the page and its scroll position while closed, and returns the focus', async () => {
    const before = document.createElement('button')
    const help = await mountPanel()
    document.body.append(before)
    before.focus()
    help.show()
    await flushPromises()
    el('[data-page="ffmpeg"]').click()
    await flushPromises()
    const article = el('.help-panel__article')
    article.scrollTop = 120
    article.dispatchEvent(new Event('scroll'))

    help.close()
    await flushPromises()
    expect(document.activeElement).toBe(before)
    await vi.waitFor(() => expect(find('.help-panel')).toBeNull())
    help.show()
    await flushPromises()
    expect(title()).toBe('Getting FFmpeg')
    expect(el('.help-panel__article').scrollTop).toBe(120)
  })

  it('leaves the focus alone until it is opened', async () => {
    const view = document.createElement('main')
    view.dataset.view = 'queue'
    view.innerHTML = '<h1>Queue</h1>'
    document.body.append(view)
    await mountPanel()
    await flushPromises()
    expect(document.activeElement).toBe(document.body)
  })

  it('offers to try again when the help does not load', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(content.loadHelp).mockRejectedValueOnce(new Error('offline'))
    await openPanel()
    expect(find('.help-panel__article')).toBeNull()
    el('[role="alert"] button').click()
    await flushPromises()
    expect(title()).toBe('Quick start')
  })
})
