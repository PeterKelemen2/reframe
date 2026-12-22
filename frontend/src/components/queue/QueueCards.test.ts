import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'

import type { JobSettings, QueueJob } from '@/api/types'
import { useSystemStore } from '@/stores/system'
import QueueView from '@/views/QueueView.vue'

import { job, mountQueue, queueDouble, resetQueue } from './testing'

const queue = queueDouble()
const editor = reactive({
  loadJob: vi.fn<(settings: JobSettings) => Promise<void>>(async () => {}),
})
vi.mock('@/stores/queue', () => ({ useQueueStore: () => queue }))
vi.mock('@/stores/editor', () => ({ useEditorStore: () => editor }))

/** The room for the jobs in a window of 820 px, and of 1100 px with a classic scrollbar. */
const CARDS = 708
const TABLE = 973
const mounted: { unmount(): void }[] = []
let resize: (width: number) => Promise<void>

beforeEach(() => {
  resetQueue(queue)
  vi.clearAllMocks()
  const observers = new Map<Element, ResizeObserverCallback>()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(element: Element): void {
        observers.set(element, this.callback)
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  )
  // jsdom has no layout: the box of the jobs reports the width it is given.
  resize = async (width) => {
    const box = document.querySelector('.queue-jobs')!
    const entry = { target: box, contentRect: { width, height: 100 } } as unknown
    observers.get(box)?.([entry as ResizeObserverEntry], {} as ResizeObserver)
    await flushPromises()
  }
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

async function show(width: number, jobs: QueueJob[]) {
  queue.jobs = jobs
  const { wrapper, router } = await mountQueue(QueueView)
  mounted.push(wrapper)
  await resize(width)
  expect(document.querySelectorAll('.queue-cards, .queue-table')).toHaveLength(1)
  return router
}

function card(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-job="${id}"]`)
  if (!found) throw new Error(`no job ${id}`)
  return found
}

function button(id: string, action: string): HTMLButtonElement {
  const found = card(id).querySelector<HTMLButtonElement>(`button[data-action="${action}"]`)
  if (!found) throw new Error(`no ${action} on ${id}`)
  return found
}

const field = (id: string, name: string) =>
  card(id).querySelector(`[data-field="${name}"]`)?.textContent?.trim()

const menu = () => document.querySelector<HTMLElement>('[role="menu"]')
const menuItems = () =>
  [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => ({
    name: item.dataset.action ?? item.dataset.move,
    disabled: item.getAttribute('aria-disabled') === 'true',
  }))
const menuNames = () => menuItems().map((item) => item.name)

/** A pointer's click: it takes the focus from where it was. */
async function press(target: HTMLElement): Promise<void> {
  target.focus()
  target.click()
  await flushPromises()
}

async function openMenu(id: string): Promise<void> {
  await press(button(id, 'more'))
  await vi.waitFor(() => expect(document.activeElement).toBe(menu()))
}

async function pick(name: string): Promise<void> {
  const item = document.querySelector<HTMLElement>(
    `[role="menuitem"]:is([data-action="${name}"], [data-move="${name}"])`,
  )
  item!.querySelector<HTMLElement>('a')!.click()
  await flushPromises()
}

const question = () => document.querySelector<HTMLElement>('[role="alertdialog"]')

async function answer(label: string): Promise<void> {
  const found = [...question()!.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  )
  await press(found!)
}

const progress = (percent: number) => ({ percent, step: 0, step_count: 1 })
const running = (id: string, percent = 10) => job(id, 'running', { progress: progress(percent) })

describe('the queue as cards', () => {
  it('shows what the table’s row shows, with the whole output name', async () => {
    const encoding = job('a', 'running', {
      progress: {
        percent: 42.5,
        fps: 24,
        speed: 1.5,
        eta: 90,
        output_size: 2048,
        step: 1,
        step_count: 2,
        step_kind: 'pass2',
      },
    })
    encoding.settings.video = { encoder: 'libx265' } as JobSettings['video']
    const done = job('b', 'done', { output_size: 4 * 1024 ** 2 })
    done.settings.source.fingerprint = { size: 10 * 1024 ** 2, mtime: 0 }
    await show(CARDS, [encoding, done, job('c')])
    useSystemStore().definitions = { video_encoders: { libx265: { label: 'x265' } } } as never
    await flushPromises()
    const names = ['state', 'source', 'output', 'preset', 'encoder', 'percent', 'step']
    expect([...names, 'fps', 'speed', 'eta', 'size'].map((name) => field('a', name))).toEqual([
      'Running',
      'a · MKV',
      'a.mkv',
      'H.265 MKV 1080p',
      'x265',
      '42.5 %',
      'Pass 2 of 2 · step 2 of 2',
      '24.0 fps',
      '1.50×',
      '1:30',
      '2 KiB',
    ])
    expect([field('b', 'size'), field('b', 'share')]).toEqual(['4.0 MiB', '(40.00%)'])
    expect(field('c', 'percent')).toBeUndefined()
    expect(card('c').querySelector('dl')).toBeNull()
  })

  it('says what an edit in place does without a tooltip', async () => {
    const inPlace = job('a')
    inPlace.settings.output = { ...inPlace.settings.output, edit_in_place: true } as never
    await show(CARDS, [inPlace])
    expect(card('a').textContent).toContain(
      'Reframe writes the changes into /media/a.mkv itself: no new file is written.',
    )
  })

  it.each([
    ['waiting', ['start', 'cancel', 'log'], ['up', 'down', 'edit', 'duplicate', 'remove']],
    ['running', ['pause', 'cancel', 'log'], ['up', 'down', 'edit', 'duplicate']],
    ['paused', ['resume', 'cancel', 'log'], ['up', 'down', 'edit', 'duplicate']],
    ['failed', ['retry', 'log'], ['up', 'down', 'edit', 'duplicate', 'remove']],
    ['done', ['log'], ['edit', 'duplicate', 'remove']],
  ] as const)('a %s job has buttons and a menu for the rest', async (state, buttons, rest) => {
    await show(CARDS, [job('x'), job('a', state), job('y')])
    const shown = [...card('a').querySelectorAll<HTMLElement>('button')]
    expect(shown.map((found) => found.dataset.action)).toEqual([...buttons, 'more'])
    // Each button but the menu's says what it does without a tooltip.
    expect(shown.slice(0, -1).every((found) => found.textContent?.trim())).toBe(true)
    await openMenu('a')
    expect(menuNames()).toEqual(rest)
    expect(menu()?.getAttribute('aria-label')).toBe('More actions for a.mkv')
  })

  it('moves a job up from the menu, and the focus stays on the moved job', async () => {
    queue.reorder.mockImplementationOnce(async () => {
      queue.jobs = [job('a'), job('c'), job('b')]
    })
    await show(CARDS, [job('a'), job('b'), job('c')])
    await openMenu('c')
    await pick('up')
    expect(queue.reorder).toHaveBeenCalledWith(['c', 'b'])
    expect(document.activeElement).toBe(button('c', 'more'))
  })

  it('offers no move past the ends of the queue', async () => {
    await show(CARDS, [job('a'), job('b')])
    await openMenu('a')
    expect(menuItems().slice(0, 2)).toEqual([
      { name: 'up', disabled: true },
      { name: 'down', disabled: false },
    ])
  })

  it('after a removal from the menu, the focus goes to the next job’s menu button', async () => {
    queue.remove.mockImplementation(async (id) => {
      queue.jobs = queue.jobs.filter((found) => found.id !== id)
    })
    await show(CARDS, [job('a', 'done'), job('b', 'done')])
    await openMenu('a')
    await pick('remove')
    expect(queue.remove).toHaveBeenCalledWith('a')
    await vi.waitFor(() => expect(document.activeElement).toBe(button('b', 'more')))
    await openMenu('b')
    await pick('remove')
    await vi.waitFor(() =>
      expect(document.activeElement?.textContent?.trim()).toBe('Go to the workspace'),
    )
  })

  it('gives the focus back to the menu’s button after Duplicate', async () => {
    await show(CARDS, [job('a', 'done')])
    await openMenu('a')
    await pick('duplicate')
    expect(queue.duplicate).toHaveBeenCalledWith('a')
    await vi.waitFor(() => expect(document.activeElement).toBe(button('a', 'more')))
  })

  it('loads a job into the editor from the menu', async () => {
    const router = await show(CARDS, [job('a', 'done')])
    await openMenu('a')
    await pick('edit')
    expect(editor.loadJob).toHaveBeenCalledWith(queue.jobs[0]?.settings)
    expect(router.currentRoute.value.name).toBe('workspace')
  })

  it('keeps an open menu while the encode goes on', async () => {
    await show(CARDS, [running('a'), job('b')])
    await openMenu('a')
    const before = menu()
    queue.jobs = [running('a', 60), job('b')]
    await flushPromises()
    expect(menu()).toBe(before)
    expect(document.activeElement).toBe(before)
    expect(field('a', 'percent')).toBe('60.0 %')
  })

  it('keeps the places in an open menu when the job ends: no Remove under the finger', async () => {
    await show(CARDS, [running('a'), job('b')])
    await openMenu('a')
    queue.jobs = [job('a', 'done'), job('b')]
    await flushPromises()
    expect(menuItems()).toEqual([
      { name: 'up', disabled: true },
      { name: 'down', disabled: true },
      { name: 'edit', disabled: false },
      { name: 'duplicate', disabled: false },
    ])
  })

  it('closes the menu of a job that leaves the queue, and focuses the next job', async () => {
    await show(CARDS, [job('a', 'done'), job('b', 'done')])
    await openMenu('a')
    queue.jobs = [job('b', 'done')]
    await flushPromises()
    await vi.waitFor(() => expect(menu()).toBeNull())
    expect(document.activeElement).toBe(button('b', 'more'))
  })
})

describe.each([
  ['cards', CARDS],
  ['table', TABLE],
] as const)('Cancel in the %s', (_name, width) => {
  it('cancels a waiting job at once', async () => {
    await show(width, [job('a')])
    await press(button('a', 'cancel'))
    expect(queue.cancel).toHaveBeenCalledWith('a')
    expect(question()).toBeNull()
  })

  it.each(['running', 'paused'] as const)('asks first for a %s job', async (state) => {
    await show(width, [job('a', state)])
    await press(button('a', 'cancel'))
    expect(question()?.textContent).toContain('a · MKV cannot continue where it stopped')
    await answer('Keep it')
    await vi.waitFor(() => expect(question()).toBeNull())
    expect(queue.cancel).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button('a', 'cancel'))

    queue.cancel.mockImplementationOnce(async () => {
      queue.jobs = [job('a', 'cancelled')]
    })
    await press(button('a', 'cancel'))
    await answer('Cancel job')
    expect(queue.cancel).toHaveBeenCalledExactlyOnceWith('a')
    await vi.waitFor(() => expect(document.activeElement).toBe(button('a', 'retry')))
  })

  it('closes the question when the job ends, and cancels nothing', async () => {
    await show(width, [running('a'), job('b')])
    await press(button('a', 'cancel'))
    queue.jobs = [running('a', 99), job('b')]
    await flushPromises()
    // A question that closes gives the focus back first and then fades out.
    expect(question()!.contains(document.activeElement)).toBe(true)
    queue.jobs = [job('a', 'done'), job('b')]
    await flushPromises()
    await vi.waitFor(() => expect(question()).toBeNull())
    expect(queue.cancel).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(button('a', 'log'))
  })

  it('closes the question when the job leaves the queue', async () => {
    await show(width, [running('a'), job('b', 'done')])
    await press(button('a', 'cancel'))
    queue.jobs = [job('b', 'done')]
    await flushPromises()
    await vi.waitFor(() => expect(question()).toBeNull())
    expect(queue.cancel).not.toHaveBeenCalled()
    expect(card('b').contains(document.activeElement)).toBe(true)
  })
})

describe('when the width changes', () => {
  it('keeps the focus on the same action of the same job', async () => {
    await show(TABLE, [job('x'), running('a')])
    button('a', 'pause').focus()
    await resize(CARDS)
    expect(document.querySelector('.queue-table')).toBeNull()
    expect(document.activeElement).toBe(button('a', 'pause'))
    await resize(TABLE)
    expect(document.querySelector('.queue-cards')).toBeNull()
    expect(document.activeElement).toBe(button('a', 'pause'))
  })

  it('puts the focus on the menu’s button for an action that a card has in its menu', async () => {
    await show(TABLE, [job('a')])
    button('a', 'duplicate').focus()
    await resize(CARDS)
    expect(document.activeElement).toBe(button('a', 'more'))
    await resize(TABLE)
    expect(document.activeElement).toBe(button('a', 'edit'))
  })

  it('closes an open menu and keeps the focus on its job', async () => {
    await show(CARDS, [job('x'), job('a')])
    await openMenu('a')
    await resize(TABLE)
    await vi.waitFor(() => expect(menu()).toBeNull())
    expect(document.activeElement).toBe(button('a', 'edit'))
  })

  it('keeps the question, whose answer gives the focus to the job’s Cancel', async () => {
    await show(TABLE, [job('x'), running('a')])
    await press(button('a', 'cancel'))
    await resize(CARDS)
    expect(question()).not.toBeNull()
    await answer('Keep it')
    await vi.waitFor(() => expect(question()).toBeNull())
    expect(document.activeElement).toBe(button('a', 'cancel'))
  })

  it('gives the focus back to the job’s Log when the log closes', async () => {
    await show(TABLE, [job('x'), running('a')])
    await press(button('a', 'log'))
    await resize(CARDS)
    document
      .querySelector<HTMLElement>('[data-component="job-log"] .p-drawer-close-button')!
      .click()
    await vi.waitFor(() => expect(document.activeElement).toBe(button('a', 'log')))
  })

  it('stays as it is while the view is not on screen', async () => {
    await show(TABLE, [job('a')])
    await resize(0)
    expect(document.querySelector('.queue-table')).not.toBeNull()
  })
})
