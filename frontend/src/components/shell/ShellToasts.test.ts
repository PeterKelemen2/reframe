import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { QueueJob } from '@/api/types'
import { useQueueStore } from '@/stores/queue'
import { useToastStore } from '@/stores/toasts'

import ShellToasts from './ShellToasts.vue'
import { mountShell } from './testing'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

async function mountToasts(setup?: () => void) {
  const result = await mountShell(ShellToasts, { setup })
  mounted.push(result.wrapper)
  return result
}

const host = () => document.querySelector<HTMLElement>('.shell-toasts')!
const at = (x: number, y: number) => () => new DOMRect(x, y, 100, 40)

function shown(): string[] {
  return [...document.querySelectorAll('.p-toast-message')].map((message) =>
    [...message.querySelectorAll('.p-toast-summary, .p-toast-detail')]
      .map((part) => part.textContent?.trim())
      .filter(Boolean)
      .join(' / '),
  )
}

describe('the toasts', () => {
  it('shows the toasts pushed before and after it mounts, once each', async () => {
    await mountToasts(() => {
      useToastStore().push({ severity: 'error', summary: 'Early', detail: 'from the boot' })
    })
    const toasts = useToastStore()
    toasts.push({ severity: 'success', summary: 'Later' })
    await flushPromises()
    toasts.push({ severity: 'info', summary: 'Third' })
    await flushPromises()
    expect(shown()).toEqual(['Early / from the boot', 'Later', 'Third'])
  })

  it('shows the toasts at the bottom right, clear of the status bar', async () => {
    await mountToasts()
    useToastStore().push({ severity: 'success', summary: 'Added' })
    await flushPromises()
    expect(host().classList.contains('p-toast-bottom-right')).toBe(true)
    expect(host().style.bottom).toContain('var(--shell-status-bar-height, 0px)')
  })

  it('moves to the other end of the window while the focus is on something it covers', async () => {
    await mountToasts()
    useToastStore().push({ severity: 'success', summary: 'Added' })
    await flushPromises()
    // jsdom lays nothing out: the message lies where its end of the window puts it.
    document.querySelector<HTMLElement>('.p-toast-message')!.getBoundingClientRect = () =>
      host().classList.contains('p-toast-top-right') ? at(900, 10)() : at(900, 600)()
    const [clear, coveredBelow, coveredAbove] = [at(100, 100), at(950, 620), at(950, 20)].map(
      (box) => {
        const button = document.createElement('button')
        button.getBoundingClientRect = box
        document.body.append(button)
        return button
      },
    ) as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement]

    clear.focus()
    await flushPromises()
    expect(host().classList.contains('p-toast-bottom-right')).toBe(true)
    coveredBelow.focus()
    await flushPromises()
    expect(host().classList.contains('p-toast-top-right')).toBe(true)
    expect([host().style.top, host().style.bottom]).toEqual([
      'calc(var(--rf-safe-top) + var(--rf-space-3))',
      'auto',
    ])
    expect(host().classList.contains('shell-toasts--aside')).toBe(false)
    coveredAbove.focus()
    await flushPromises()
    expect(host().classList.contains('p-toast-bottom-right')).toBe(true)
    expect(host().classList.contains('shell-toasts--aside')).toBe(false)
  })

  it('goes out of sight while the focus is on something it covers at both ends', async () => {
    await mountToasts()
    useToastStore().push({ severity: 'success', summary: 'Added' })
    await flushPromises()
    document.querySelector<HTMLElement>('.p-toast-message')!.getBoundingClientRect = () =>
      new DOMRect(900, 0, 100, 720)
    const covered = document.createElement('button')
    covered.getBoundingClientRect = () => new DOMRect(950, 300, 20, 20)
    const clear = document.createElement('button')
    clear.getBoundingClientRect = () => new DOMRect(100, 300, 20, 20)
    document.body.append(covered, clear)
    covered.focus()
    await flushPromises()
    expect(host().classList.contains('shell-toasts--aside')).toBe(true)
    clear.focus()
    await flushPromises()
    expect(host().classList.contains('shell-toasts--aside')).toBe(false)
  })

  it('keeps a toast in the store while it is on screen, and removes it when it is closed', async () => {
    await mountToasts()
    const toasts = useToastStore()
    toasts.push({ severity: 'error', summary: 'Server unreachable' })
    toasts.push({ severity: 'warn', summary: 'Other' })
    await flushPromises()
    expect(toasts.items.map((toast) => toast.summary)).toEqual(['Server unreachable', 'Other'])

    document.querySelector<HTMLButtonElement>('.p-toast-message .p-toast-close-button')?.click()
    await flushPromises()
    expect(toasts.items.map((toast) => toast.summary)).toEqual(['Other'])
    expect(shown()).toEqual(['Other'])
  })
})

const action = (name: string) =>
  document.querySelector<HTMLButtonElement>(`.p-toast-message [data-action="${name}"]`)

async function pushQueued(setup?: () => void) {
  const result = await mountToasts(setup)
  useToastStore().push({
    severity: 'success',
    summary: '12 episodes queued',
    detail: 'H.265 MKV 1080p',
    path: '/output/Anime Show',
    actions: ['start', 'openQueue', 'undo'],
    jobs: ['a', 'b'],
  })
  await flushPromises()
  return result
}

describe('the toast of an add', () => {
  it('shows the preset and the folder, and Start now while jobs wait', async () => {
    await pushQueued(() => {
      useQueueStore().jobs = [{ id: 'a', state: 'waiting' } as QueueJob]
    })
    expect(shown()).toEqual(['12 episodes queued / H.265 MKV 1080p'])
    expect(document.querySelector('.shell-toasts__path')?.textContent?.trim()).toBe(
      '/output/Anime Show',
    )
    expect(action('start')?.textContent?.trim()).toBe('Start now')
    expect(action('openQueue')?.textContent?.trim()).toBe('Open queue')
  })

  it('has no Start now when nothing waits or the queue runs', async () => {
    await pushQueued()
    expect(action('start')).toBeNull()
    expect(action('openQueue')).not.toBeNull()
  })

  it('starts the queue with Start now and closes', async () => {
    await pushQueued(() => {
      useQueueStore().jobs = [{ id: 'a', state: 'waiting' } as QueueJob]
    })
    const start = vi.spyOn(useQueueStore(), 'start').mockResolvedValue()
    action('start')?.click()
    await flushPromises()
    expect(start).toHaveBeenCalledExactlyOnceWith()
    expect(useToastStore().items).toEqual([])
    expect(shown()).toEqual([])
  })

  it('takes out the jobs that still wait with Undo, and closes', async () => {
    await pushQueued(() => {
      useQueueStore().jobs = [
        { id: 'a', state: 'running' } as QueueJob,
        { id: 'b', state: 'waiting' } as QueueJob,
        { id: 'c', state: 'waiting' } as QueueJob,
      ]
    })
    const remove = vi.spyOn(useQueueStore(), 'remove').mockResolvedValue()
    expect(action('undo')?.textContent?.trim()).toBe('Undo')
    action('undo')?.click()
    await flushPromises()
    expect(remove).toHaveBeenCalledExactlyOnceWith('b')
    expect(shown()).toEqual([])
  })

  it('has no Undo once none of its jobs waits', async () => {
    await pushQueued(() => {
      useQueueStore().jobs = [{ id: 'a', state: 'running' } as QueueJob]
    })
    expect(action('undo')).toBeNull()
  })

  it('has no Open queue on the Queue view, and no actions when none is left', async () => {
    const { router } = await pushQueued()
    await router.push({ name: 'queue' })
    await flushPromises()
    expect(action('openQueue')).toBeNull()
    expect(document.querySelector('.shell-toasts__actions')).toBeNull()
  })

  it('opens the Queue view with Open queue and closes', async () => {
    const { router } = await pushQueued()
    action('openQueue')?.click()
    // The view's chunk loads before the route changes.
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('queue'))
    expect(useToastStore().items).toEqual([])
  })
})
