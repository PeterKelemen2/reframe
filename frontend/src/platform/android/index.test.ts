import { afterEach, describe, expect, it, vi } from 'vitest'

import { createAndroidApp } from './index'
import { CHOOSE_TIMEOUT, CHUNK_BYTES, WRITE_TIMEOUT } from './save'
import { FakeNative } from './testing'

const settle = () => new Promise((resolve) => setTimeout(resolve))
const ALL = ['back', 'push', 'save', 'servers', 'theme']

async function app(features: string[] = ALL) {
  const native = new FakeNative(features)
  const shell = createAndroidApp(native)
  await settle()
  return { native, shell }
}

/** An app that takes a file and keeps the bytes it was sent. */
function saving(native: FakeNative) {
  const parts: string[] = []
  native
    .on('saveStart', () => ({ ok: true, file: 3 }))
    .on('saveChunk', ({ data }) => {
      parts.push(data as string)
      return { ok: true }
    })
    .on('saveEnd', () => ({ ok: true }))
  return () => Uint8Array.from(parts.flatMap((part) => [...atob(part)].map((c) => c.charCodeAt(0))))
}

afterEach(() => {
  vi.useRealTimers()
})

describe('the Android app', () => {
  it('saves a file in chunks of at most 256 KB of base64, one answer at a time', async () => {
    const { native, shell } = await app()
    const written = saving(native)
    const bytes = new Uint8Array(CHUNK_BYTES * 2 + 5).map((_, at) => at % 251)
    const outcome = await shell.save(new Blob([bytes], { type: 'text/csv;charset=utf-8' }), 'a.csv')
    expect(outcome).toBe('saved')
    expect(native.of('saveStart')).toMatchObject([
      { name: 'a.csv', mime: 'text/csv', size: bytes.length },
    ])
    const chunks = native.of('saveChunk')
    expect(chunks.map((chunk) => chunk.file)).toEqual([3, 3, 3])
    expect(chunks.map((chunk) => (chunk.data as string).length)).toEqual([256_000, 256_000, 8])
    expect(written()).toEqual(bytes)
    expect(native.sent.at(-1)).toMatchObject({ type: 'saveEnd', file: 3 })
  })

  it('sends the next chunk only after the answer', async () => {
    const { native, shell } = await app()
    native.on('saveStart', () => ({ ok: true, file: 1 }))
    void shell.save(new Blob([new Uint8Array(CHUNK_BYTES + 1)]), 'a')
    await vi.waitFor(() => expect(native.of('saveChunk')).toHaveLength(1))
    await settle()
    expect(native.of('saveChunk')).toHaveLength(1)
    native.receive({ id: native.of('saveChunk')[0]!.id, ok: true })
    await vi.waitFor(() => expect(native.of('saveChunk')).toHaveLength(2))
  })

  it('saves an empty file without a chunk, and names a type for one without', async () => {
    const { native, shell } = await app()
    saving(native)
    expect(await shell.save(new Blob([]), 'empty')).toBe('saved')
    expect(native.of('saveStart')).toMatchObject([{ mime: 'application/octet-stream', size: 0 }])
    expect(native.of('saveChunk')).toEqual([])
  })

  it.each([
    ['cancelled', { ok: false, error: 'cancelled' }],
    ['busy', { ok: false, error: 'busy' }],
    ['failed', { ok: false, error: 'something new' }],
    ['failed', { ok: true }],
  ])('is %s when the app answers the start with %o', async (outcome, answer) => {
    const { native, shell } = await app()
    native.on('saveStart', () => answer)
    expect(await shell.save(new Blob(['x']), 'a')).toBe(outcome)
    expect(native.of('saveChunk')).toEqual([])
  })

  it('stops at a chunk that fails, and reports a file that did not close', async () => {
    const { native, shell } = await app()
    saving(native)
    native.on('saveChunk', () => ({ ok: false, error: 'failed' }))
    expect(await shell.save(new Blob(['x']), 'a')).toBe('failed')
    expect(native.of('saveEnd')).toEqual([])
    saving(native)
    native.on('saveEnd', () => ({ ok: false, error: 'failed' }))
    expect(await shell.save(new Blob(['x']), 'a')).toBe('failed')
  })

  it('gives the user time on the Save screen, and ends a file that gets no answer', async () => {
    const { native, shell } = await app()
    vi.useFakeTimers()
    let outcome: string | undefined
    void shell.save(new Blob(['x']), 'a').then((result) => (outcome = result))
    await vi.advanceTimersByTimeAsync(CHOOSE_TIMEOUT - 1)
    expect(outcome).toBeUndefined()
    native.receive({ id: native.of('saveStart')[0]!.id, ok: true, file: 1 })
    await vi.waitFor(() => expect(native.of('saveChunk')).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(WRITE_TIMEOUT)
    expect(outcome).toBe('failed')
  })

  it('sends nothing of a feature that the app does not offer', async () => {
    const { native, shell } = await app([])
    shell.setDark(true)
    shell.setOverlayOpen(true)
    shell.onBack(() => true)
    expect(await shell.switchServer()).toBe(false)
    expect(native.sent.map((message) => message.type)).toEqual(['hello'])
  })

  it('reports the first overlay and the last one, also one open before the answer', async () => {
    const native = new FakeNative()
    const shell = createAndroidApp(native)
    shell.setOverlayOpen(true)
    expect(native.of('overlay')).toEqual([])
    native.receive({ id: 1, ok: true, features: ['back'] })
    await settle()
    shell.setOverlayOpen(true)
    shell.setOverlayOpen(false)
    shell.setOverlayOpen(false)
    expect(native.of('overlay').map((message) => message.open)).toEqual([true, false])
  })

  it('answers each back, also when the page fails to close', async () => {
    const { native, shell } = await app()
    const close = vi.fn<() => boolean>().mockReturnValueOnce(true).mockReturnValueOnce(false)
    shell.onBack(close)
    native.receive({ type: 'back' })
    native.receive({ type: 'back' })
    close.mockImplementation(() => {
      throw new Error('broken')
    })
    expect(() => native.receive({ type: 'back' })).toThrow('broken')
    expect(native.of('backDone').map((message) => message.handled)).toEqual([true, false, false])
  })

  it('colours the theme, switches the server and passes on the notices', async () => {
    const { native, shell } = await app()
    shell.setDark(true)
    expect(native.of('theme')).toEqual([{ type: 'theme', dark: true }])
    native.on('switchServer', () => ({ ok: true }))
    expect(await shell.switchServer()).toBe(true)
    native.on('switchServer', () => ({ ok: false, error: 'failed' }))
    expect(await shell.switchServer()).toBe(false)

    const open = vi.fn<(path: string) => void>()
    const changed = vi.fn<() => void>()
    shell.onOpen(open)
    shell.onPushChanged(changed)
    native.receive({ type: 'open', path: '/queue' })
    native.receive({ type: 'open' })
    native.receive({ type: 'pushChanged' })
    expect(open.mock.calls).toEqual([['/queue']])
    expect(changed).toHaveBeenCalledOnce()
  })

  it('reads a state with missing fields as nothing known', async () => {
    const { native, shell } = await app()
    native.on('pushState', () => ({ ok: true }))
    expect(await shell.push.state()).toEqual({
      on: false,
      device: null,
      publicKey: null,
      way: null,
      ways: [],
      registration: null,
    })
    native.on('pushState', () => ({
      ok: true,
      ways: [{ id: 'google' }, null, { name: 'x' }, { id: 'io.heckel.ntfy', name: 'ntfy' }],
      registration: { name: 'Phone', endpoint: 'https://x' },
    }))
    expect(await shell.push.state()).toMatchObject({
      ways: [
        { id: 'google', name: null },
        { id: 'io.heckel.ntfy', name: 'ntfy' },
      ],
      registration: null,
    })
  })

  it('takes only the errors it knows of pushOn', async () => {
    const { native, shell } = await app()
    native.on('pushOn', () => ({ ok: false, error: 'permission_blocked' }))
    expect(await shell.push.turnOn('key', 'google')).toEqual({
      ok: false,
      error: 'permission_blocked',
    })
    native.on('pushOn', () => ({ ok: false, error: 'unknown_type' }))
    expect(await shell.push.turnOn('key', 'google')).toEqual({ ok: false, error: 'failed' })
    native.on('pushOn', () => ({ ok: true }))
    expect(await shell.push.turnOn('key', 'google')).toEqual({ ok: false, error: 'failed' })
    expect(native.of('pushOn')[0]).toMatchObject({ publicKey: 'key', way: 'google' })
  })
})
