import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useHelpStore } from '@/stores/help'
import { useSystemStore } from '@/stores/system'

import NavBar from './NavBar.vue'
import { mountShell } from './testing'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

async function mountBar(path = '/', mode: 'token' | 'password' = 'token') {
  const result = await mountShell(NavBar, {
    path,
    setup: () => {
      const system = useSystemStore()
      system.auth = { mode, authenticated: true }
      system.connection = 'open'
    },
  })
  mounted.push(result.wrapper)
  return result
}

const find = (selector: string) => document.querySelector<HTMLElement>(selector)
const more = () => find('.nav-bar [data-action="more"]')!

const status = () => find('.nav-bar > [role="status"]')!
const current = () =>
  [...document.querySelectorAll('.nav-bar [aria-current]')].map((item) => item.textContent?.trim())

async function openSheet(): Promise<void> {
  more().focus()
  more().click()
  await vi.waitFor(() => expect(find('.nav-sheet')).not.toBeNull())
  await flushPromises()
}

const sheetClosed = () => vi.waitFor(() => expect(find('.nav-sheet')).toBeNull())

describe("the phone's navigation bar", () => {
  it('marks More as the current item while one of the views in its sheet is open', async () => {
    const { router } = await mountBar()
    expect(current()).toEqual(['Workspace'])
    await router.push('/settings')
    expect(current()).toEqual(['More'])
    await router.push('/activity')
    expect(current()).toEqual(['More'])
    await router.push('/queue')
    expect(current()).toEqual(['Queue'])
  })

  it('opens a view from the sheet and closes the sheet', async () => {
    const { router } = await mountBar()
    await openSheet()
    find('.nav-sheet [data-view="presets"]')!.click()
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('presets'))
    await sheetClosed()
  })

  it('gives the focus back to More when the sheet closes without a choice', async () => {
    await mountBar()
    await openSheet()
    find('.nav-sheet .p-drawer-close-button')!.click()
    await sheetClosed()
    expect(document.activeElement).toBe(more())
  })

  it('opens Help with the focus on More, where Help gives it back', async () => {
    await mountBar()
    await openSheet()
    let opener: Element | null = null
    const help = useHelpStore()
    vi.spyOn(help, 'show').mockImplementation(() => {
      opener = document.activeElement
    })
    find('.nav-sheet [data-action="help"]')!.click()
    await vi.waitFor(() => expect(help.show).toHaveBeenCalledOnce())
    expect(opener).toBe(more())
  })

  it('signs out from the sheet, only where the server has a password', async () => {
    await mountBar()
    await openSheet()
    expect(find('.nav-sheet [data-action="logout"]')).toBeNull()
    mounted.pop()!.unmount()

    await mountBar('/', 'password')
    const logout = vi.spyOn(useSystemStore(), 'logout').mockResolvedValue()
    await openSheet()
    find('.nav-sheet [data-action="logout"]')!.click()
    await flushPromises()
    expect(logout).toHaveBeenCalledOnce()
  })

  it('says in the bar that the connection is lost, and nothing while it is open', async () => {
    await mountBar()
    expect(status().textContent).toBe('')
    useSystemStore().connection = 'reconnecting'
    await flushPromises()
    expect(status().textContent).toContain('Connection lost, reconnecting…')
  })
})
