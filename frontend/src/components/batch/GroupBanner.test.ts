import { flushPromises } from '@vue/test-utils'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Ref } from 'vue'

import { configureClient } from '@/api/client'
import { deferred, FakeServer } from '@/api/testing/fakes'
import type { Schemas, SourceEntry } from '@/api/types'
import PresetNameDialog from '@/components/presets/PresetNameDialog.vue'
import { nameConflict, presetList, userPreset } from '@/components/presets/testing'
import { mountShell } from '@/components/shell/testing'
import { sampleJob, samplePreset } from '@/editor/testing/samples'
import { useEditorStore } from '@/stores/editor'
import { templateOfPreset } from '@/stores/presets'
import { useSourcesStore } from '@/stores/sources'
import { useToastStore } from '@/stores/toasts'
import { useUiStore } from '@/stores/ui'

import ApplyToGroupDialog from './ApplyToGroupDialog.vue'
import GroupBanner from './GroupBanner.vue'

const queue = vi.hoisted(() => ({
  queueGroup: vi.fn<(id: string) => Promise<void>>(),
  cancelDetection: vi.fn<() => Promise<void>>(),
  busy: { value: false } as Ref<boolean>,
  detection: { value: null } as Ref<{ message: string } | null>,
}))
vi.mock('@/composables/useQueueGroup', async () => {
  const { computed, ref } = await import('vue')
  queue.busy = ref(false)
  queue.detection = ref(null)
  return {
    useQueueGroup: () => ({
      busy: computed(() => queue.busy.value),
      queueGroup: queue.queueGroup,
      detection: computed(() => queue.detection.value),
      cancelDetection: queue.cancelDetection,
    }),
  }
})

const episodes: SourceEntry[] = [1, 2, 5].map((n) => ({
  id: `e0${n}`,
  path: `/m/show/Show.S01E0${n}.mkv`,
  source: null,
}))

const grouping: Schemas['BatchGrouping'] = {
  groups: [
    {
      id: 'g1',
      name: 'Show S01',
      level: 'standard',
      representative: '/m/show/Show.S01E01.mkv',
      fingerprint: {} as Schemas['Fingerprint'],
      members: episodes.map((episode, index) => ({
        path: episode.path,
        season: 1,
        episode: [1, 2, 5][index],
        match: 'exact',
      })),
    },
  ],
  issues: [],
}

const TEMPLATE = templateOfPreset(samplePreset())

let server: FakeServer
const mounted: { unmount(): void }[] = []

beforeEach(() => {
  server = new FakeServer()
  configureClient({ baseUrl: 'http://server', token: 't', fetch: server.fetch })
  queue.queueGroup.mockReset().mockResolvedValue()
  queue.cancelDetection.mockReset().mockResolvedValue()
  queue.busy.value = false
  queue.detection.value = null
})

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

type Target = 'group' | 'member' | 'alone'

async function mountBanner(target: Target) {
  let stores:
    | { editor: ReturnType<typeof useEditorStore>; sources: ReturnType<typeof useSourcesStore> }
    | undefined
  const result = await mountShell(GroupBanner, {
    setup: () => {
      const sources = useSourcesStore()
      const editor = useEditorStore()
      sources.entries = [...episodes, { id: 'movie', path: '/m/movie.mkv', source: null }]
      sources.grouping = grouping
      sources.activeId = target === 'alone' ? 'movie' : 'e01'
      editor.target =
        target === 'group'
          ? {
              kind: 'group',
              groupId: 'g1',
              sourceId: 'e01',
              job: sampleJob(),
              template: TEMPLATE,
              presetId: null,
              overrides: { e02: [{ op: 'replace', path: '/job/range', value: { kind: 'full' } }] },
              scope: 'group',
            }
          : { kind: 'job', sourceId: target === 'member' ? 'e02' : 'movie', job: sampleJob() }
      stores = { editor, sources }
    },
  })
  mounted.push(result.wrapper)
  if (stores === undefined) throw new Error('no stores')
  const { editor, sources } = stores
  return {
    wrapper: result.wrapper,
    editor,
    sources,
    showFile: vi.spyOn(editor, 'showFile').mockResolvedValue(),
    setScope: vi.spyOn(editor, 'setScope').mockResolvedValue(),
    editGroup: vi.spyOn(editor, 'editGroup').mockResolvedValue(true),
    applyPreset: vi.spyOn(editor, 'applyPreset').mockResolvedValue(),
    select: vi.spyOn(sources, 'select').mockResolvedValue(),
  }
}

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)
const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim()

async function click(selector: string): Promise<void> {
  const element = $(selector)
  if (element === null) throw new Error(`no ${selector}`)
  element.click()
  await flushPromises()
}

/** Opens the banner's More menu and picks its item of `action`. */
async function more(action: string): Promise<void> {
  await click('[data-action="group-more"]')
  await click(`[role="menuitem"][data-action="${action}"] .p-menu-item-content`)
}

describe('the group banner', () => {
  it('names the edited group, its size and the shown file: short on screen, whole to a screen reader', async () => {
    await mountBanner('group')
    const title = $('[data-state="group"] [data-field="title"]')
    expect(text(title)).toBe('Editing group “Show S01” (3 files) — showing E01')
    expect(title?.classList.contains('rf-sr-only')).toBe(true)
    expect(text($('.group-banner__name'))).toBe('Show S01')
    expect($('.group-banner__name')?.getAttribute('aria-hidden')).toBe('true')
    expect(text($('.group-banner__count'))).toBe('3 files')
    const shown = $('[data-field="shown"] [aria-labelledby]')
    const label = document.getElementById(shown?.getAttribute('aria-labelledby') ?? '')
    expect(text(label)).toBe('showing')
    expect($('[data-state="member"]')).toBeNull()
  })

  it('keeps Check group in the row, and Save as preset and Close group in More', async () => {
    await mountBanner('group')
    expect($('.group-banner__actions [data-action="check-group"]')).not.toBeNull()
    expect($('[data-action="save-as-preset"]')).toBeNull()
    expect($('[data-action="close-group"]')).toBeNull()
    const button = $('[data-action="group-more"]')
    expect(button?.getAttribute('aria-label')).toBe('More group actions')
    expect(button?.getAttribute('aria-expanded')).toBe('false')
    await click('[data-action="group-more"]')
    expect(button?.getAttribute('aria-expanded')).toBe('true')
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((item) =>
      item.getAttribute('data-action'),
    )
    expect(items).toEqual(['save-as-preset', 'close-group'])
  })

  it('shows another file of the group from the switcher, labelled as in the panel', async () => {
    const { wrapper, showFile } = await mountBanner('group')
    const switcher = wrapper.findComponent(Select)
    expect(switcher.props('options')).toEqual([
      { label: 'E01', value: 'e01' },
      { label: 'E02', value: 'e02' },
      { label: 'E05', value: 'e05' },
    ])
    switcher.vm.$emit('update:modelValue', 'e05')
    await flushPromises()
    expect(showFile).toHaveBeenCalledExactlyOnceWith('e05')
  })

  it('switches where the edits go: the group or the shown file only', async () => {
    const { wrapper, setScope } = await mountBanner('group')
    const scope = wrapper.findComponent(SelectButton)
    expect(scope.props('modelValue')).toBe('group')
    expect(scope.findAll('[role="radio"], button').map((option) => option.text())).toEqual([
      'Group',
      'This file only (E01)',
    ])
    // A narrow banner hides the shown file, which the switcher beside it names.
    expect(scope.get('.group-banner__scope-shown').text()).toBe('(E01)')
    scope.vm.$emit('update:modelValue', 'file')
    await flushPromises()
    expect(setScope).toHaveBeenCalledExactlyOnceWith('file')
  })

  it('shows the scope asked for while the editor asks, and the old one after a cancel', async () => {
    const { wrapper, setScope } = await mountBanner('group')
    const answered = deferred<void>()
    setScope.mockImplementation(() => answered.promise)
    const scope = wrapper.findComponent(SelectButton)
    scope.vm.$emit('update:modelValue', 'file')
    await flushPromises()
    expect(scope.props('modelValue')).toBe('file')
    answered.resolve()
    await flushPromises()
    expect(scope.props('modelValue')).toBe('group')
  })

  it('marks the banner while the edits go to the shown file only', async () => {
    const { editor } = await mountBanner('group')
    const banner = $('[data-state="group"]')
    expect(banner?.dataset.scope).toBe('group')
    if (editor.target?.kind === 'group') editor.target = { ...editor.target, scope: 'file' }
    await flushPromises()
    expect(banner?.dataset.scope).toBe('file')
  })

  it('explains the shown file, Apply edits to and Check group in its help', async () => {
    await mountBanner('group')
    const button = $('[data-action="group-help"]')
    expect(button?.getAttribute('aria-label')).toBe('About group editing')
    await click('[data-action="group-help"]')
    const popup = document.getElementById(button?.getAttribute('aria-controls') ?? '')
    expect([...(popup?.querySelectorAll('dt') ?? [])].map(text)).toEqual([
      'Shown file',
      'Apply edits to: Group',
      'Apply edits to: This file only',
      'Check group',
    ])
    expect(text(popup)).toContain('An edit changes only the shown file.')
  })

  it("leaves the group's chapter names to the Chapters tab", async () => {
    const { wrapper } = await mountBanner('group')
    expect(wrapper.find('[data-field="chapter-names"]').exists()).toBe(false)
  })

  it('checks the group in the matrix, and leaves queueing to the status bar', async () => {
    await mountBanner('group')
    const openMatrix = vi.spyOn(useUiStore(), 'openMatrix')
    await click('[data-action="check-group"]')
    expect(openMatrix).toHaveBeenCalledOnce()
    expect($('[data-action="queue-group"]')).toBeNull()
  })

  it('shows the crop detection while the group is queued, and Cancel stops it', async () => {
    await mountBanner('group')
    // The status bar's add, which started the queueing.
    const add = document.createElement('button')
    add.className = 'status-bar__add'
    document.body.append(add)
    expect($('[data-state="detecting-crop"]')).toBeNull()
    queue.busy.value = true
    queue.detection.value = { message: 'Detecting the crop: file 2 of 8' }
    await flushPromises()
    expect(text($('[data-state="detecting-crop"] [role="status"]'))).toBe(
      'Detecting the crop: file 2 of 8',
    )
    // It takes the banner's place: the banner's controls are out of reach until it ends.
    expect($('[data-state="group"]')?.hasAttribute('inert')).toBe(true)
    const cancel = $('[data-action="cancel-detection"]') as HTMLButtonElement
    expect(cancel.getAttribute('aria-label')).toBe('Cancel the crop detection: nothing is queued')
    cancel.focus()
    await click('[data-action="cancel-detection"]')
    expect(queue.cancelDetection).toHaveBeenCalledOnce()
    queue.busy.value = false
    queue.detection.value = null
    await flushPromises()
    expect($('[data-state="detecting-crop"]')).toBeNull()
    expect($('[data-state="group"]')?.hasAttribute('inert')).toBe(false)
    expect(document.activeElement).toBe(add)
  })

  it('says that the group could not be checked, and asks again with Try again', async () => {
    const { editor } = await mountBanner('group')
    const retry = vi.spyOn(editor, 'retryMatrix').mockImplementation(() => undefined)
    expect($('[data-state="matrix-error"]')).toBeNull()
    editor.matrixError = 'The server is not reachable.'
    await flushPromises()
    expect(text($('[data-state="matrix-error"] [role="alert"]'))).toBe(
      'The group could not be checked: The server is not reachable.',
    )
    $('[data-action="retry-matrix"]')?.focus()
    await click('[data-action="retry-matrix"]')
    expect(retry).toHaveBeenCalledOnce()
    editor.matrixError = null
    await flushPromises()
    expect($('[data-state="matrix-error"]')).toBeNull()
    // Try again left with its line: the focus goes on to Check group.
    expect(document.activeElement).toBe($('[data-action="check-group"]'))
  })

  it('closes the group through the editor, which asks where unplaced edits go', async () => {
    const { editor } = await mountBanner('group')
    const close = vi.spyOn(editor, 'closeGroup').mockResolvedValue()
    await more('close-group')
    expect(close).toHaveBeenCalledOnce()
  })

  it('shows the crop detection of a group queued while a file of it is open alone', async () => {
    await mountBanner('member')
    queue.detection.value = { message: 'Detecting the crop: file 2 of 8' }
    await flushPromises()
    expect(text($('[data-state="detecting-crop"] [role="status"]'))).toBe(
      'Detecting the crop: file 2 of 8',
    )
  })

  it('offers Apply to group while a file of a group is open as one job', async () => {
    await mountBanner('member')
    expect($('[data-state="group"]')).toBeNull()
    expect(text($('[data-state="member"] [data-field="title"]'))).toBe(
      'Editing this file alone, not group “Show S01”',
    )
    // Edit group is the group row's, in the sources panel.
    expect($('[data-action="edit-group"]')).toBeNull()
    await click('[data-action="apply-to-group"]')
    expect($('[data-dialog="apply-to-group"]')).not.toBeNull()
  })

  it('shows nothing for a file in no group', async () => {
    await mountBanner('alone')
    expect($('.group-banner')).toBeNull()
  })

  it('gives the focus back to Apply to group when its dialog has closed', async () => {
    const { wrapper } = await mountBanner('member')
    await click('[data-action="apply-to-group"]')
    await click('[data-action="apply-cancel"]')
    const dialog = wrapper.findComponent(ApplyToGroupDialog)
    expect(dialog.props('visible')).toBe(false)
    // The focus was in the dialog, which has left the page.
    ;(document.activeElement as HTMLElement | null)?.blur()
    dialog.findComponent({ name: 'Dialog' }).vm.$emit('after-hide')
    await flushPromises()
    expect(document.activeElement).toBe($('[data-action="apply-to-group"]'))
  })
})

async function save(name: string): Promise<void> {
  await more('save-as-preset')
  const input = $('.preset-name-dialog__name') as HTMLInputElement
  input.value = name
  input.dispatchEvent(new Event('input'))
  await flushPromises()
  await click('.preset-name-dialog__submit')
}

describe('Save as preset', () => {
  it('saves the template without the overrides, reads the presets again, and makes it the group’s preset', async () => {
    const saved = userPreset('u9', 'Anime BD')
    server.on('POST /api/batch/save-preset', saved).on('GET /api/presets', presetList([saved]))
    const { wrapper, applyPreset } = await mountBanner('group')
    await save('Anime BD')
    expect(
      server.requests.find((request) => request.path === '/api/batch/save-preset')?.body,
    ).toEqual({
      template: TEMPLATE,
      name: 'Anime BD',
      category: 'Custom',
      description: '',
    })
    expect(server.count('GET /api/presets')).toBe(1)
    expect(applyPreset).toHaveBeenCalledExactlyOnceWith('u9')
    expect(useToastStore().items.map((toast) => toast.summary)).toEqual(['Preset “Anime BD” saved'])
    expect(wrapper.findComponent(PresetNameDialog).props('visible')).toBe(false)
  })

  it('shows a taken name at the field and saves nothing', async () => {
    server.on('POST /api/batch/save-preset', () => nameConflict('Anime BD', 'Anime BD (2)'))
    const { applyPreset } = await mountBanner('group')
    await save('Anime BD')
    expect(text($('.preset-name-dialog'))).toContain('A preset named “Anime BD” already exists.')
    expect(applyPreset).not.toHaveBeenCalled()
    expect(useToastStore().items).toEqual([])
  })
})
