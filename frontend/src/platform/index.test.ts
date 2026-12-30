import { createPinia, setActivePinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'

async function loadPlatform() {
  vi.resetModules()
  const { platform } = await import('./index')
  return platform
}

describe('platform selector', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('picks the web implementation by default (.env)', async () => {
    expect(import.meta.env.VITE_PLATFORM).toBe('web')
    const platform = await loadPlatform()
    expect(platform.kind).toBe('web')
    expect(platform.revealInFolder('/tmp/x')).toBeNull()
    await expect(platform.backend()).resolves.toEqual({ baseUrl: window.location.origin })
  })

  it('picks the desktop implementation when VITE_PLATFORM=desktop', async () => {
    vi.stubEnv('VITE_PLATFORM', 'desktop')
    const platform = await loadPlatform()
    expect(platform.kind).toBe('desktop')
    expect(platform.desktop).not.toBeNull()
    expect(platform.app).toBeNull()
  })
})

function installBridge() {
  const native = { postMessage: vi.fn<(text: string) => void>(), onmessage: null }
  Object.assign(window, { reframeAndroid: native })
  return native
}

describe('the page in the Android app', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  afterEach(() => {
    Reflect.deleteProperty(window, 'reframeAndroid')
  })

  it('asks the app what it offers as it starts, and is as a browser without one', async () => {
    expect((await loadPlatform()).app).toBeNull()
    const native = installBridge()
    const platform = await loadPlatform()
    expect(platform.app).not.toBeNull()
    expect(native.postMessage.mock.calls.map(([text]) => JSON.parse(text))).toEqual([
      { id: 1, type: 'hello', bridge: 1 },
    ])
  })

  it('sends no system notification of its own', async () => {
    const shown = vi.fn<() => void>()
    vi.stubGlobal(
      'Notification',
      class {
        static permission = 'granted'
        constructor() {
          shown()
        }
        addEventListener(): void {}
      },
    )
    await (await loadPlatform()).notify('Job done', 'a.mkv')
    expect(shown).toHaveBeenCalledOnce()
    installBridge()
    await (await loadPlatform()).notify('Job done', 'a.mkv')
    expect(shown).toHaveBeenCalledOnce()
  })
})

describe('web platform', () => {
  it('leaves playing video to the browser, which reports what it cannot play', async () => {
    const platform = await loadPlatform()
    expect(await platform.canPlayVideo()).toBe(true)
  })

  it('shows taskbar progress in the document title', async () => {
    setActivePinia(createPinia())
    document.title = 'Reframe'
    const platform = await loadPlatform()
    platform.setTaskbarProgress(0.423, '42%')
    expect(document.title).toBe('42% · Reframe')
    platform.setTaskbarProgress(null, null)
    expect(document.title).toBe('Reframe')
  })

  it('words the progress title with a message, which a translation may reorder', async () => {
    document.title = 'Reframe'
    const platform = await loadPlatform()
    // The platform's own module graph: `loadPlatform` loaded it anew.
    const { createAppI18n } = await import('@/i18n')
    const { createApp } = await import('vue')
    const i18n = createAppI18n()
    i18n.global.mergeLocaleMessage('en', { app: { progressTitle: '{title} ({progress})' } })
    const app = createApp({}).use(createPinia()).use(i18n)
    app.runWithContext(() => platform.setTaskbarProgress(0.42, '42%'))
    expect(document.title).toBe('Reframe (42%)')
    app.runWithContext(() => platform.setTaskbarProgress(null, null))
  })

  it('opens the file browser for files and gives its choice, or nothing when cancelled', async () => {
    const platform = await loadPlatform()
    const { currentRequest, finish } = await import('@/components/sources/fileBrowser')
    const picked = platform.pickFiles({ multiple: true, filters: ['.MKV', 'mp4'] })
    const request = currentRequest()
    expect(request).toMatchObject({ mode: 'files', multiple: true, filters: ['mkv', 'mp4'] })
    finish(request!, ['/m/a.mkv', '/m/b.mkv'])
    expect(await picked).toEqual(['/m/a.mkv', '/m/b.mkv'])
    expect(currentRequest()).toBeNull()

    const cancelled = platform.pickFiles({ multiple: false })
    finish(currentRequest()!, null)
    expect(await cancelled).toEqual([])
  })

  it('opens the file browser for a folder and for a path to save', async () => {
    const platform = await loadPlatform()
    const { currentRequest, finish } = await import('@/components/sources/fileBrowser')
    const folder = platform.pickFolder({ title: 'Output folder' })
    expect(currentRequest()).toMatchObject({ mode: 'folder', title: 'Output folder' })
    finish(currentRequest()!, ['/srv/out'])
    expect(await folder).toBe('/srv/out')

    const save = platform.pickSavePath({ defaultPath: '/srv/out/a.mkv' })
    expect(currentRequest()).toMatchObject({ mode: 'save', defaultPath: '/srv/out/a.mkv' })
    finish(currentRequest()!, null)
    expect(await save).toBeNull()
  })

  it('cancels an open picker when another one opens', async () => {
    const platform = await loadPlatform()
    const { currentRequest, finish } = await import('@/components/sources/fileBrowser')
    const first = platform.pickFiles({ multiple: true })
    const stale = currentRequest()!
    const second = platform.pickFolder()
    expect(await first).toEqual([])
    finish(stale, ['/m/late.mkv'])
    expect(currentRequest()).toMatchObject({ mode: 'folder' })
    finish(currentRequest()!, ['/m'])
    expect(await second).toBe('/m')
  })
})
