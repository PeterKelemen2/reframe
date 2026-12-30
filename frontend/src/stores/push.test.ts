import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { configureClient } from '@/api/client'
import { FakeServer, json, problem } from '@/api/testing/fakes'
import { platform } from '@/platform'
import { createAndroidApp } from '@/platform/android'
import { FakeNative } from '@/platform/android/testing'

import { LEAVE_WAIT, usePushStore } from './push'

const INFO = 'GET /api/push'
const REGISTER = 'POST /api/push/devices'
const ONE = 'aaaaaaaaaaaaaaaa'
const DELETE_ONE = `DELETE /api/push/devices/${ONE}`

const REGISTRATION = { name: 'Redmi 12', endpoint: 'https://push/x', p256dh: 'p', auth: 'a' }

function device(id: string = ONE) {
  return { id, name: 'Redmi 12', created_at: '2026-12-28T10:00:00Z', last_result: null }
}

let server: FakeServer
let native: FakeNative
/** What the fake app knows. */
let phone: {
  on: boolean
  device: string | null
  publicKey: string | null
  way: string | null
  ways: object[]
  registration: typeof REGISTRATION | null
}
let devices: ReturnType<typeof device>[]

const types = () => native.sent.map((message) => message.type).slice(1)
const settle = () => new Promise((resolve) => setTimeout(resolve))

async function setup() {
  native = new FakeNative(['push'])
  native
    .on('pushState', () => ({ ok: true, ...phone }))
    .on('pushOn', () => {
      phone.registration = REGISTRATION
      return { ok: true, registration: REGISTRATION, device: phone.device }
    })
    .on('pushRegistered', ({ device: id }) => {
      Object.assign(phone, { on: true, device: id, registration: null, publicKey: 'key' })
      return { ok: true }
    })
    .on('pushOff', () => {
      Object.assign(phone, { on: false, device: null, registration: null })
      return { ok: true }
    })
  platform.app = createAndroidApp(native)
  await settle()
  return usePushStore()
}

function on(extra: Partial<typeof phone> = {}): void {
  Object.assign(phone, { on: true, device: ONE, publicKey: 'key', way: 'google', ...extra })
  devices = [device()]
}

beforeEach(() => {
  setActivePinia(createPinia())
  phone = {
    on: false,
    device: null,
    publicKey: null,
    way: null,
    ways: [{ id: 'google' }],
    registration: null,
  }
  devices = []
  server = new FakeServer()
    .on(INFO, () => ({ public_key: 'key', devices }))
    .on(REGISTER, ({ body }: { body: unknown }) => {
      const saved = device((body as { id?: string }).id ?? ONE)
      devices = [saved]
      return json(saved, 201)
    })
    .on(DELETE_ONE, () => {
      devices = []
      return new Response(null, { status: 204 })
    })
  configureClient({ baseUrl: 'http://server', token: null, fetch: server.fetch })
})

afterEach(() => {
  platform.app = null
  configureClient({ fetch: null })
  vi.useRealTimers()
})

describe('the start check', () => {
  it('asks only the phone when it is off', async () => {
    const push = await setup()
    await push.check()
    expect(types()).toEqual(['pushState'])
    expect(server.requests).toEqual([])
  })

  it('leaves a phone that the server has as it is', async () => {
    const push = await setup()
    on()
    await push.check()
    expect(push.phone?.on).toBe(true)
    expect(types()).toEqual(['pushState'])
    expect(server.count(REGISTER)).toBe(0)
  })

  it('sends a new address and tells the app that the server has it', async () => {
    const push = await setup()
    on({ registration: REGISTRATION })
    await push.check()
    expect(server.requests.find((r) => r.method === 'POST')?.body).toEqual({
      ...REGISTRATION,
      id: ONE,
    })
    expect(native.of('pushRegistered')).toMatchObject([{ device: ONE }])
    expect(push.phone?.registration).toBeNull()
  })

  it.each([
    ['the server no longer has the phone', () => (devices = [])],
    ['the server has another key', () => (phone.publicKey = 'old')],
    [
      'the phone was removed while its address changed',
      () => {
        devices = []
        phone.registration = REGISTRATION
      },
    ],
  ])('switches off when %s', async (_name, arrange) => {
    const push = await setup()
    on()
    arrange()
    await push.check()
    expect(native.of('pushOff')).toHaveLength(1)
    expect(server.count(REGISTER)).toBe(0)
    expect(push.phone?.on).toBe(false)
  })

  it.each([
    ['cannot be reached', () => Promise.reject(new TypeError('offline'))],
    ['wants a login', () => problem(401, 'auth.required', 'Sign in')],
    ['cannot send', () => problem(409, 'push.not_available', 'No', 'not the owner')],
    ['has no password', () => problem(503, 'auth.no_password', 'No password')],
  ])('turns nothing off when the list of a server that %s is read', async (_name, answer) => {
    const push = await setup()
    on({ registration: REGISTRATION })
    server.on(INFO, answer)
    await push.check()
    expect(native.of('pushOff')).toEqual([])
    expect(server.count(REGISTER)).toBe(0)
  })

  it.each([
    ['is lost', () => Promise.reject(new TypeError('offline'))],
    ['ran out of its login', () => problem(401, 'auth.required', 'Sign in')],
    ['meets an error', () => problem(500, 'server.error', 'Broken')],
  ])('turns nothing off when the new address %s', async (_name, answer) => {
    const push = await setup()
    on({ registration: REGISTRATION })
    server.on(REGISTER, answer)
    await push.check()
    expect(server.count(REGISTER)).toBe(1)
    expect(native.of('pushOff')).toEqual([])
    expect(push.phone?.on).toBe(true)
  })

  it('switches off and says why when the server refuses the new address', async () => {
    const push = await setup()
    on({ registration: REGISTRATION })
    server.on(REGISTER, () => problem(422, 'push.host_refused', 'Not allowed', 'ntfy.example'))
    await push.check()
    expect(native.of('pushOff')).toHaveLength(1)
    expect(push.problem).toEqual({ kind: 'refused', detail: 'Not allowed. ntfy.example' })
  })
})

describe('turning on', () => {
  it('asks the server, then the phone, registers and confirms', async () => {
    const push = await setup()
    await push.check(true)
    const turned = push.turnOn('google')
    expect(push.working).toBe('on')
    await turned
    expect(native.of('pushOn')).toMatchObject([{ publicKey: 'key', way: 'google' }])
    expect(server.requests.find((r) => r.method === 'POST')?.body).toEqual(REGISTRATION)
    expect(native.of('pushRegistered')).toMatchObject([{ device: ONE }])
    expect(push.phone?.on).toBe(true)
    expect(push.list?.devices).toHaveLength(1)
    expect(push.working).toBeNull()
  })

  it('keeps the id that the phone has', async () => {
    const push = await setup()
    on({ way: 'google' })
    await push.check()
    await push.turnOn('io.heckel.ntfy')
    expect(server.requests.find((r) => r.method === 'POST')?.body).toMatchObject({ id: ONE })
  })

  it('shows the error of the phone and asks the server for nothing more', async () => {
    const push = await setup()
    native.on('pushOn', () => ({ ok: false, error: 'no_answer' }))
    await push.turnOn('io.heckel.ntfy')
    expect(push.problem).toEqual({ kind: 'no_answer', way: 'io.heckel.ntfy' })
    expect(server.count(REGISTER)).toBe(0)
  })

  it('says nothing when the user has just said no in the app', async () => {
    const push = await setup()
    native.on('pushOn', () => ({ ok: false, error: 'cancelled' }))
    await push.turnOn('io.heckel.ntfy')
    expect(push.problem).toBeNull()
    expect(push.working).toBeNull()
    expect(server.count(REGISTER)).toBe(0)
  })

  it.each([
    ['refuses', () => problem(409, 'push.too_many_devices', 'Too many phones', '50')],
    ['is not reached', () => Promise.reject(new TypeError('offline'))],
  ])('stays off when the server %s', async (_name, answer) => {
    const push = await setup()
    server.on(REGISTER, answer)
    await push.turnOn('google')
    expect(native.of('pushOff')).toHaveLength(1)
    expect(push.phone?.on).toBe(false)
    expect(push.problem?.kind).toBe('refused')
  })

  it('keeps a phone on whose new way could not be sent to the server', async () => {
    const push = await setup()
    on()
    await push.check()
    server.on(REGISTER, () => Promise.reject(new TypeError('offline')))
    await push.turnOn('io.heckel.ntfy')
    expect(native.of('pushOff')).toEqual([])
    expect(push.phone?.on).toBe(true)
  })
})

describe('turning off', () => {
  it('removes the phone at the server, then at the app', async () => {
    const push = await setup()
    on()
    await push.check(true)
    await push.turnOff()
    expect(server.count(DELETE_ONE)).toBe(1)
    expect(native.of('pushOff')).toHaveLength(1)
    expect(push.phone?.on).toBe(false)
    expect(push.list?.devices).toEqual([])
  })

  it('takes a phone that the server does not know', async () => {
    const push = await setup()
    on()
    server.on(DELETE_ONE, () => problem(404, 'push.unknown_device', 'No such phone'))
    await push.turnOff()
    expect(push.phone?.on).toBe(false)
    expect(push.problem).toBeNull()
  })

  it('stays on when the server cannot remove it', async () => {
    const push = await setup()
    on()
    server.on(DELETE_ONE, () => Promise.reject(new TypeError('offline')))
    await push.turnOff()
    expect(native.of('pushOff')).toEqual([])
    expect(push.problem?.kind).toBe('refused')
  })
})

describe('before a logout', () => {
  it('removes the phone at the server, then at the app', async () => {
    const push = await setup()
    on()
    const order: string[] = []
    server.on(DELETE_ONE, () => {
      order.push('server')
      return new Response(null, { status: 204 })
    })
    native.on('pushOff', () => {
      order.push('app')
      return { ok: true }
    })
    await push.leave()
    expect(order).toEqual(['server', 'app'])
    expect(push.leaving).toBe(false)
  })

  it('has the app forget also when the server fails or says nothing', async () => {
    const push = await setup()
    on()
    server.on(DELETE_ONE, () => problem(500, 'server.error', 'Broken'))
    await push.leave()
    expect(native.of('pushOff')).toHaveLength(1)

    // The fetch of the test does not hear the signal, so the answer comes as an abort would.
    server.on(DELETE_ONE, () => new Promise((_resolve, reject) => setTimeout(reject, LEAVE_WAIT)))
    on()
    vi.useFakeTimers()
    const left = push.leave()
    await vi.advanceTimersByTimeAsync(LEAVE_WAIT)
    await left
    expect(native.of('pushOff')).toHaveLength(2)
  })

  it('takes back a registration that was under way', async () => {
    const push = await setup()
    let answer: (() => void) | null = null
    native.on(
      'pushOn',
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ ok: true, registration: REGISTRATION, device: null })
        }),
    )
    const turned = push.turnOn('google')
    await vi.waitFor(() => expect(answer).not.toBeNull())
    await push.leave()
    answer!()
    await turned
    expect(server.count(REGISTER)).toBe(0)
    expect(native.of('pushOff')).toHaveLength(2)
  })

  it('takes back a registration that the server answers after the logout', async () => {
    const push = await setup()
    let answer: (() => void) | null = null
    server.on(
      REGISTER,
      () =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(json(device(), 201))
        }),
    )
    server.on(DELETE_ONE, () => problem(401, 'auth.required', 'Sign in'))
    const turned = push.turnOn('google')
    await vi.waitFor(() => expect(answer).not.toBeNull())
    await push.leave()
    answer!()
    await turned
    expect(server.count(DELETE_ONE)).toBe(1)
    expect(native.of('pushRegistered')).toHaveLength(0)
    expect(native.of('pushOff')).toHaveLength(2)
    expect(push.problem).toBeNull()
  })
})

describe('the list of phones', () => {
  it('removes a phone, and switches this one off with it', async () => {
    const push = await setup()
    on()
    await push.check(true)
    await push.remove(ONE)
    expect(push.list?.devices).toEqual([])
    expect(native.of('pushOff')).toHaveLength(1)
  })

  it('shows the result of a test, and removes a phone that is gone', async () => {
    const push = await setup()
    on()
    await push.check(true)
    const test = `POST /api/push/devices/${ONE}/test`
    const result = { at: '2026-12-28T10:00:00Z', ok: false, problem: 'no answer' }
    server.on(test, { ...device(), last_result: result })
    expect(await push.sendTest(ONE)).toBeNull()
    expect(push.list?.devices[0]?.last_result).toEqual(result)
    server.on(test, () => problem(409, 'push.device_gone', 'Gone', 'It was removed.'))
    expect(await push.sendTest(ONE)).toBe('Gone. It was removed.')
    expect(push.list?.devices).toEqual([])
    expect(native.of('pushOff')).toHaveLength(1)
  })

  it('reads the list in a browser and keeps why it cannot', async () => {
    const push = usePushStore()
    await push.check(true)
    expect(push.list?.public_key).toBe('key')
    server.on(INFO, () => problem(409, 'push.not_available', 'Cannot send', 'Desktop.'))
    await push.check(true)
    expect(push.list).toBeNull()
    expect(push.listError).toBe('Cannot send. Desktop.')
  })
})
