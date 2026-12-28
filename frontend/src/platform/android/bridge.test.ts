import { afterEach, describe, expect, it, vi } from 'vitest'

import { createBridge } from './bridge'
import { FakeNative } from './testing'

const settle = () => new Promise((resolve) => setTimeout(resolve))

afterEach(() => {
  vi.useRealTimers()
})

describe('the bridge', () => {
  it('says hello first and offers what the answer lists', async () => {
    const native = new FakeNative(['save', 'push'])
    const bridge = createBridge(native)
    expect(native.sent).toEqual([{ id: 1, type: 'hello', bridge: 1 }])
    expect([...bridge.features.value]).toEqual([])
    await settle()
    expect([...bridge.features.value]).toEqual(['save', 'push'])
  })

  it('takes a late answer to hello', async () => {
    vi.useFakeTimers()
    const native = new FakeNative()
    const bridge = createBridge(native)
    await vi.advanceTimersByTimeAsync(60_000)
    native.receive({ id: 1, ok: true, bridge: 1, features: ['theme'] })
    await vi.advanceTimersByTimeAsync(0)
    expect([...bridge.features.value]).toEqual(['theme'])
  })

  it('offers nothing for an answer without a list, and ignores what is not a message', async () => {
    const native = new FakeNative()
    const bridge = createBridge(native)
    for (const junk of ['', '{', 'null', '7', '[1]', '"x"']) native.receive(junk)
    native.onmessage?.({ data: { id: 1, ok: true, features: ['save'] } })
    native.receive({ id: 1, ok: true })
    await settle()
    expect([...bridge.features.value]).toEqual([])
    expect(native.sent).toHaveLength(1)
  })

  it('gives each request its own answer, by its number', async () => {
    const native = new FakeNative()
    const bridge = createBridge(native)
    const first = bridge.request('pushState')
    const second = bridge.request('pushOff')
    expect(native.sent.map((message) => message.id)).toEqual([1, 2, 3])
    native.receive({ id: 3, ok: false, error: 'busy' })
    native.receive({ id: 2, ok: true, on: true })
    expect(await first).toEqual({ id: 2, ok: true, on: true })
    expect(await second).toEqual({ id: 3, ok: false, error: 'busy' })
  })

  it('ends a request that gets no answer after its time', async () => {
    vi.useFakeTimers()
    const native = new FakeNative()
    const bridge = createBridge(native)
    const answer = bridge.request('pushState', {}, 5_000)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(await answer).toEqual({ ok: false, error: 'timeout' })
    native.receive({ id: 2, ok: true })
  })

  it('answers a request it does not know, and ignores such a notice', () => {
    const native = new FakeNative()
    const bridge = createBridge(native)
    const heard = vi.fn<() => void>()
    bridge.on('back', heard)
    native.receive({ id: 9, type: 'reboot' })
    native.receive({ type: 'reboot' })
    expect(native.sent.slice(1)).toEqual([{ id: 9, ok: false, error: 'unknown_type' }])
    native.receive({ type: 'back', extra: 1 })
    expect(heard).toHaveBeenCalledOnce()
  })

  it('fails a request that cannot be posted', async () => {
    const native = new FakeNative()
    const bridge = createBridge(native)
    native.postMessage = () => {
      throw new Error('gone')
    }
    expect(await bridge.request('pushState')).toEqual({ ok: false, error: 'failed' })
  })
})
