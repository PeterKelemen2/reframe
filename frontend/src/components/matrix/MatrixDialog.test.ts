import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import PrimeVue from 'primevue/config'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, ref } from 'vue'
import { createMemoryHistory, type Router } from 'vue-router'

import type { BatchResolution, SourceEntry } from '@/api/types'
import type { GroupDetection } from '@/composables/useQueueGroup'
import { createAppI18n } from '@/i18n'
import { createAppRouter } from '@/router'
import type { EditorTarget } from '@/stores/editor'
import { useUiStore } from '@/stores/ui'

import MatrixDialog from './MatrixDialog.vue'
import { animeResolution, animeSources, sourceIdOf } from './testing'

// Test doubles of the editor and sources stores and of the queue composables: the members their
// contracts give.
const editor = reactive({
  target: null as EditorTarget | null,
  resolution: null as BatchResolution | null,
  resolving: false,
  matrixError: null as string | null,
  retryMatrix: vi.fn<() => void>(),
  pickTrack: vi.fn<() => void>(),
})
const sources = reactive({ entries: [] as SourceEntry[] })
const actions = {
  addLabel: ref('Add 12 episodes to queue'),
  queued: ref<number | null>(null),
  queuedLabel: ref('12 queued · Open queue'),
  canAdd: ref(true),
  busy: ref(false),
}
const detection = ref<GroupDetection | null>(null)
const group = {
  queueGroup: vi.fn<
    (groupId: string, options?: { reviewed?: boolean; matching?: boolean }) => Promise<boolean>
  >(async () => true),
  detection: computed(() => detection.value),
  cancelDetection: vi.fn<() => Promise<void>>(async () => {}),
  question: computed(() => null),
  answer: vi.fn<() => void>(),
}
vi.mock('@/stores/editor', () => ({ useEditorStore: () => editor }))
vi.mock('@/stores/sources', () => ({ useSourcesStore: () => sources }))
vi.mock('@/composables/useQueueActions', () => ({ useQueueActions: () => actions }))
vi.mock('@/composables/useQueueGroup', () => ({ useQueueGroup: () => group }))

const mounted: { unmount(): void }[] = []
let router: Router

async function settle(): Promise<void> {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 20))
  await flushPromises()
}

async function mountDialog() {
  const pinia = createPinia()
  setActivePinia(pinia)
  router = createAppRouter(createMemoryHistory())
  await router.push('/')
  await router.isReady()
  mounted.push(
    mount(MatrixDialog, {
      attachTo: document.body,
      global: {
        plugins: [pinia, router, createAppI18n(), [PrimeVue, { theme: 'none' }]],
        // The dialog binds its Escape key when its enter transition runs.
        stubs: { transition: false },
      },
    }),
  )
  const ui = useUiStore()
  ui.openMatrix()
  await settle()
  return ui
}

function dialog(): HTMLElement | null {
  return document.querySelector('.matrix-dialog')
}

function rows(): number {
  return document.querySelectorAll('[data-row-mark]').length
}

beforeEach(() => {
  editor.target = { kind: 'group', groupId: 'g', overrides: {} } as unknown as EditorTarget
  editor.resolution = animeResolution()
  editor.resolving = false
  editor.matrixError = null
  editor.retryMatrix.mockClear()
  sources.entries = animeSources()
  actions.queued.value = null
  actions.canAdd.value = true
  actions.busy.value = false
  detection.value = null
  group.queueGroup.mockClear()
  group.queueGroup.mockImplementation(async () => true)
  group.cancelDetection.mockClear()
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(() => 720)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(() => 1200)
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(() => document.body)
})

afterEach(() => {
  vi.restoreAllMocks()
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

describe('the matrix dialog', () => {
  it("shows the group's name, its file count and the batch's problems on top", async () => {
    editor.resolution = {
      ...animeResolution(),
      issues: [
        { severity: 'error', code: 'batch.name_collision', path: 'output.path', message: 'Two' },
      ],
    }
    await mountDialog()
    expect(dialog()?.querySelector('.p-dialog-title')?.textContent).toBe(
      'Check group “Anime Show S01”',
    )
    expect(dialog()?.querySelector('[data-role="count"]')?.textContent?.trim()).toBe('12 files')
    expect(dialog()?.querySelector('.matrix-dialog__issues')?.textContent).toContain('Two')
    expect(rows()).toBe(12)
  })

  it('shows only the files with problems when asked', async () => {
    await mountDialog()
    dialog()?.querySelector<HTMLInputElement>('#matrix-problems-only')?.click()
    await settle()
    expect(rows()).toBe(2)
  })

  it('closes with its button and with Escape, but Escape in a popover closes the popover only', async () => {
    const ui = await mountDialog()
    const cell = document.querySelector<HTMLElement>(
      `[data-row-mark="${sourceIdOf(5)}"]`,
    ) as HTMLElement
    cell.click()
    await settle()
    const popover = document.querySelector('.matrix-popover')
    popover?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    await settle()
    expect(ui.matrixOpen).toBe(true)

    cell.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    expect(ui.matrixOpen).toBe(false)

    ui.openMatrix()
    await settle()
    dialog()?.querySelector<HTMLButtonElement>('.p-dialog-close-button')?.click()
    expect(ui.matrixOpen).toBe(false)

    // A click on text leaves the focus nowhere: Escape still closes the matrix.
    ui.openMatrix()
    await settle()
    ;(document.activeElement as HTMLElement | null)?.blur()
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }),
    )
    expect(ui.matrixOpen).toBe(false)
  })
})

describe('the matrix dialog for a screen reader and the keyboard', () => {
  it('keeps its live region and changes its text while the group is resolved again', async () => {
    await mountDialog()
    const live = dialog()?.querySelector('[role="status"]')
    expect(live?.textContent?.trim()).toBe('')
    editor.resolving = true
    await settle()
    expect(dialog()?.querySelector('[role="status"]')).toBe(live)
    expect(live?.textContent?.trim()).toBe('Updating…')
  })

  it('names its maximize button by what it does, and focuses the first row first', async () => {
    await mountDialog()
    expect(document.activeElement?.getAttribute('data-row-mark')).toBe(sourceIdOf(1))
    const maximize = dialog()?.querySelector<HTMLButtonElement>('.p-dialog-maximize-button')
    expect(maximize?.getAttribute('aria-label')).toBe('Maximize')
    maximize?.click()
    await settle()
    expect(maximize?.getAttribute('aria-label')).toBe('Restore size')
  })

  it('focuses the problems-only box first while there is no matrix yet', async () => {
    editor.resolution = null
    editor.resolving = true
    await mountDialog()
    expect(document.activeElement?.id).toBe('matrix-problems-only')
  })

  it('moves that first focus to the first row when the matrix comes', async () => {
    editor.resolution = null
    editor.resolving = true
    await mountDialog()
    editor.resolution = animeResolution()
    editor.resolving = false
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-row-mark')).toBe(sourceIdOf(1)),
    )
  })

  it('leaves the focus on the problems-only box once the user has pressed a key there', async () => {
    editor.resolution = null
    editor.resolving = true
    await mountDialog()
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    editor.resolution = animeResolution()
    editor.resolving = false
    await settle()
    await settle()
    expect(rows()).toBe(12)
    expect(document.activeElement?.id).toBe('matrix-problems-only')
  })
})

function queueButton(): HTMLButtonElement {
  const found = dialog()?.querySelector<HTMLButtonElement>('[data-action="queue"]')
  if (!found) throw new Error('no queue button')
  return found
}

describe('the matrix footer', () => {
  it('queues the group as the status bar names it, without the question, and closes', async () => {
    const ui = await mountDialog()
    expect(queueButton().textContent?.trim()).toBe('Add 12 episodes to queue')
    expect(queueButton().className).not.toContain('p-button-secondary')
    queueButton().click()
    await settle()
    expect(group.queueGroup).toHaveBeenCalledExactlyOnceWith('g', {
      reviewed: true,
      matching: false,
    })
    expect(ui.matrixOpen).toBe(false)
  })

  it('leads with the files like the shown one when some differ, and still queues all', async () => {
    // E05's A2 takes its commentary too: it differs from E01. E11 has an error.
    const resolution = animeResolution()
    const e05 = resolution.rows?.[4]
    const a2 = e05?.matches?.find((match) => match.kind === 'audio' && match.rule === 1)
    if (!a2) throw new Error('no A2 match')
    a2.streams = [2, 3]
    editor.resolution = resolution
    const ui = await mountDialog()
    const matching = dialog()?.querySelector<HTMLButtonElement>('[data-action="queue-matching"]')
    expect(matching?.textContent?.trim()).toBe('Queue 10 like E01')
    expect(matching?.className).not.toContain('p-button-outlined')
    expect(queueButton().textContent?.trim()).toBe('Queue all 11')
    expect(queueButton().className).toContain('p-button-outlined')
    matching?.click()
    await settle()
    expect(group.queueGroup).toHaveBeenCalledExactlyOnceWith('g', {
      reviewed: true,
      matching: true,
    })
    expect(ui.matrixOpen).toBe(false)
  })

  it('stays open when nothing went into the queue', async () => {
    group.queueGroup.mockImplementation(async () => false)
    const ui = await mountDialog()
    queueButton().click()
    await settle()
    expect(ui.matrixOpen).toBe(true)
  })

  it('keeps the first focus off the footer', async () => {
    await mountDialog()
    expect(document.activeElement).not.toBe(queueButton())
    expect(document.activeElement?.getAttribute('data-row-mark')).toBe(sourceIdOf(1))
  })

  it('shows the wait and the crop detection, which it can cancel', async () => {
    await mountDialog()
    actions.busy.value = true
    actions.canAdd.value = false
    detection.value = { message: 'Measuring the crop of E03…' }
    await settle()
    expect(queueButton().getAttribute('aria-busy')).toBe('true')
    expect(queueButton().getAttribute('aria-disabled')).toBe('true')
    expect(dialog()?.querySelector('[data-field="detection"]')?.textContent).toBe(
      'Measuring the crop of E03…',
    )
    dialog()?.querySelector<HTMLButtonElement>('[data-action="cancel-detection"]')?.click()
    expect(group.cancelDetection).toHaveBeenCalledOnce()
  })

  it('says that the group is queued, and opens the queue', async () => {
    actions.queued.value = 12
    const ui = await mountDialog()
    expect(queueButton().textContent?.trim()).toBe('12 queued · Open queue')
    expect(queueButton().className).toContain('p-button-outlined')
    expect(queueButton().disabled).toBe(false)
    queueButton().click()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('queue'))
    expect(ui.matrixOpen).toBe(false)
    expect(group.queueGroup).not.toHaveBeenCalled()
  })
})

describe('a failed resolve', () => {
  it('shows the failure with Try again, and the matrix it keeps as out of date', async () => {
    editor.matrixError = 'The server could not be reached.'
    await mountDialog()
    const alert = dialog()?.querySelector('[role="alert"]')
    expect(alert?.textContent).toContain(
      'The matrix could not be updated: The server could not be reached.',
    )
    expect(alert?.textContent).toContain('out of date')
    const shown = dialog()?.querySelector<HTMLElement>('[data-state="outdated"]')
    expect(shown?.hasAttribute('inert')).toBe(true)
    expect(shown?.querySelectorAll('[data-row-mark]')).toHaveLength(12)
    dialog()?.querySelector<HTMLButtonElement>('[data-role="retry"]')?.click()
    expect(editor.retryMatrix).toHaveBeenCalledOnce()

    editor.matrixError = null
    await settle()
    expect(dialog()?.querySelector('[role="alert"]')).toBeNull()
    expect(dialog()?.querySelector('[data-state="outdated"]')).toBeNull()
    expect(dialog()?.querySelector('.matrix-dialog__matrix')?.hasAttribute('inert')).toBe(false)
  })

  it('moves the focus from the matrix it makes inert to Try again', async () => {
    await mountDialog()
    expect(document.activeElement?.closest('.matrix')).not.toBeNull()
    editor.matrixError = 'Boom'
    await settle()
    expect(document.activeElement?.getAttribute('data-role')).toBe('retry')
  })

  it('says that there is no matrix yet when the first resolve failed', async () => {
    editor.resolution = null
    editor.matrixError = 'Boom'
    await mountDialog()
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain(
      'There is no matrix yet.',
    )
    expect(dialog()?.querySelector('[data-role="retry"]')).not.toBeNull()
    expect(rows()).toBe(0)
  })
})
