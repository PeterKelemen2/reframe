import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'

import type { JobSettings, QueueJob } from '@/api/types'
import { setPhoneLayout } from '@/composables/usePhoneLayout'
import { useSystemStore } from '@/stores/system'
import QueueView from '@/views/QueueView.vue'

import { job, mountQueue, queueDouble, resetQueue } from './testing'

vi.mock('@/composables/useStages', () => ({ useStages: () => ({ shown: ref(1) }) }))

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
  setPhoneLayout(false)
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
    // Its state says that it is done.
    expect(field('b', 'percent')).toBeUndefined()
    expect(card('b').querySelector('[role="progressbar"]')).toBeNull()
    expect(field('c', 'percent')).toBeUndefined()
    expect(card('c').querySelector('dl')).toBeNull()
  })

  it('names the FFmpeg that a started job ran with', async () => {
    const started = job('a', 'done', {
      started_at: '2026-10-29T10:01:00Z',
      plan: { job_type: 'encode', ffmpeg_version: 'n9.1-7' } as QueueJob['plan'],
    })
    await show(CARDS, [started])
    expect(field('a', 'ffmpeg')).toBe('FFmpeg n9.1-7')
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
    expect(editor.loadJob).toHaveBeenCalledWith(queue.jobs[0]?.settings, 'a')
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

  it('keeps the menu, a sheet on a phone, when the cards behind it scroll', async () => {
    setPhoneLayout(true)
    await show(CARDS, [job('a')])
    const cards = document.querySelector<HTMLElement>('.queue-cards')!
    cards.style.overflow = 'auto'
    const scrolled = async () => {
      await openMenu('a')
      cards.dispatchEvent(new Event('scroll'))
      await flushPromises()
      return button('a', 'more').getAttribute('aria-expanded')
    }
    expect(await scrolled()).toBe('true')
    // Beside its button, as on a tablet, it would be left behind.
    setPhoneLayout(false)
    await flushPromises()
    expect(await scrolled()).toBe('false')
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

  it('asks also for a waiting job while the connection is lost: it can be at work', async () => {
    await show(width, [job('a')])
    useSystemStore().connection = 'reconnecting'
    await press(button('a', 'cancel'))
    expect(queue.cancel).not.toHaveBeenCalled()
    await answer('Cancel job')
    expect(queue.cancel).toHaveBeenCalledExactlyOnceWith('a')
  })

  it('takes an answer to a question that has just closed by itself, and cancels nothing', async () => {
    await show(width, [running('a')])
    await press(button('a', 'cancel'))
    const failed = vi.fn<(event: ErrorEvent) => void>((event) => event.preventDefault())
    window.addEventListener('error', failed)
    queue.jobs = [job('a', 'done')]
    await flushPromises()
    await answer('Cancel job')
    window.removeEventListener('error', failed)
    expect(failed).not.toHaveBeenCalled()
    expect(queue.cancel).not.toHaveBeenCalled()
    await vi.waitFor(() => expect(question()).toBeNull())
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

const unavailable = () =>
  job('a', 'failed', {
    issues: [
      {
        severity: 'error',
        code: 'encoder.unavailable',
        path: 'video.encoder',
        message: 'hevc_nvenc is not available.',
        fixes: [{ label: 'Use libx265', target: 'job', patch: [] }],
      },
    ],
  } as Partial<QueueJob>)
const fix = (name: string) => document.querySelector<HTMLElement>(`.encoder-fixes__${name}`)!

describe.each([
  ['cards', CARDS],
  ['table', TABLE],
] as const)('the fixes of a failed job in the %s', (_name, width) => {
  it('keeps the focus on Check again while it looks and finds nothing new', async () => {
    await show(width, [unavailable()])
    let answered: () => void
    vi.spyOn(useSystemStore(), 'rescanEncoders').mockReturnValue(
      new Promise((resolve) => (answered = resolve)),
    )
    await press(fix('check'))
    expect(document.activeElement).toBe(fix('check'))
    expect(fix('check').getAttribute('aria-disabled')).toBe('true')
    answered!()
    await flushPromises()
    expect(document.activeElement).toBe(fix('check'))
    expect(fix('check').getAttribute('aria-disabled')).toBeNull()
  })

  it('puts the focus on the job when Check again retries it', async () => {
    await show(width, [job('x'), unavailable()])
    const system = useSystemStore()
    vi.spyOn(system, 'rescanEncoders').mockResolvedValue()
    vi.spyOn(system, 'encoderStatus').mockReturnValue({ state: 'available' } as never)
    queue.retry.mockImplementationOnce(async () => {
      queue.jobs = [job('x'), job('a')]
    })
    await press(fix('check'))
    expect(document.activeElement).toBe(button('a', 'start'))
  })

  it('puts the focus on the job that takes the place of the fixed one', async () => {
    await show(width, [job('x'), unavailable(), job('y')])
    queue.retryWith.mockImplementationOnce(async () => {
      queue.jobs = [job('x'), job('new'), unavailable(), job('y')]
      await flushPromises()
      queue.replacementOf.mockImplementation((id) => (id === 'a' ? 'new' : undefined))
      queue.jobs = [job('x'), job('new'), job('y')]
    })
    await press(fix('fix'))
    expect(document.activeElement).toBe(button('new', 'start'))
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

  it('focuses the view when the log closes and its job is gone', async () => {
    await show(CARDS, [job('x'), job('a', 'done')])
    await press(button('a', 'log'))
    queue.jobs = [job('x')]
    await flushPromises()
    document
      .querySelector<HTMLElement>('[data-component="job-log"] .p-drawer-close-button')!
      .click()
    await vi.waitFor(() => expect(document.querySelector('[data-component="job-log"]')).toBeNull())
    expect(document.activeElement).toBe(document.querySelector('main h1'))
  })

  it('stays as it is while the view is not on screen', async () => {
    await show(TABLE, [job('a')])
    await resize(0)
    expect(document.querySelector('.queue-table')).not.toBeNull()
  })
})
