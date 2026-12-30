import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'

import { ApiError, apiQuiet, unwrap } from '@/api/client'
import { text } from '@/api/text'
import type { Schemas } from '@/api/types'
import { platform } from '@/platform'
import type { AppPush, PhoneState, PushError, PushRegistration } from '@/platform/types'

export type PushInfo = Schemas['PushInfo']
export type PushDevice = Schemas['PushDevice']

export interface PhoneProblem {
  /** `silent`: the app did not answer. `refused`: the server's answer, in `detail`. */
  kind: Exclude<PushError, 'cancelled'> | 'silent' | 'refused'
  detail?: string
  /** The way that was tried. */
  way?: string
}

/** How long a logout waits for the server before it goes on without the answer. */
export const LEAVE_WAIT = 8_000

function described(error: unknown): string {
  if (!(error instanceof ApiError)) throw error
  const { title, detail } = error.problem
  return detail ? text('push.refused', { title, detail }) : title
}

/** The server said no to this registration; anything else can pass by itself. */
function isRefusal({ status, problem }: ApiError): boolean {
  if (problem.code === 'auth.no_password') return true
  return status >= 400 && status < 500 && status !== 401
}

/** The app's side of push; `null` in a browser, and until the app says that it has one. */
function app(): AppPush | null {
  return platform.app?.has('push') === true ? platform.app.push : null
}

/**
 * The phones that get the server's notifications, and in the Android app the phone that shows
 * this page. What changes the phone's state runs one at a time.
 */
export const usePushStore = defineStore('push', () => {
  const list = shallowRef<PushInfo | null>(null)
  /** Why the server's list could not be read. */
  const listError = ref<string | null>(null)
  const phone = shallowRef<PhoneState | null>(null)
  const working = ref<'on' | 'off' | null>(null)
  const problem = shallowRef<PhoneProblem | null>(null)
  const leaving = ref(false)
  /** A logout or a switch off: what began before it must not register the phone. */
  let generation = 0
  let last: Promise<unknown> = Promise.resolve()

  function serial<T>(task: () => Promise<T>): Promise<T> {
    const next = last.then(task)
    last = next.catch(() => undefined)
    return next
  }

  async function loadList(): Promise<PushInfo | null> {
    try {
      list.value = unwrap(await apiQuiet.GET('/api/push'))
      listError.value = null
    } catch (error) {
      listError.value = described(error)
      list.value = null
    }
    return list.value
  }

  async function readPhone(): Promise<PhoneState | null> {
    const state = (await app()?.state()) ?? null
    if (state !== null) phone.value = state
    if (state !== null && problem.value?.kind === 'silent') problem.value = null
    if (state === null && app() !== null) problem.value = { kind: 'silent' }
    return state
  }

  /** The app forgets this server's registration. */
  async function forget(): Promise<void> {
    await app()?.off()
    await readPhone()
  }

  function dropFromList(id: string): void {
    if (list.value === null) return
    list.value = { ...list.value, devices: list.value.devices.filter((d) => d.id !== id) }
  }

  function putInList(device: PushDevice): void {
    if (list.value === null) return
    const known = list.value.devices.some((d) => d.id === device.id)
    const devices = known
      ? list.value.devices.map((d) => (d.id === device.id ? device : d))
      : [...list.value.devices, device]
    list.value = { ...list.value, devices }
  }

  async function deleteDevice(id: string, signal?: AbortSignal): Promise<void> {
    try {
      unwrap(
        await apiQuiet.DELETE('/api/push/devices/{device_id}', {
          params: { path: { device_id: id } },
          signal,
        }),
      )
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 404) throw error
    }
    dropFromList(id)
  }

  /** Gives the server the registration and tells the app that it has it. */
  async function send(
    registration: PushRegistration,
    known: string | null,
    started: number,
  ): Promise<void> {
    const body = known === null ? registration : { ...registration, id: known }
    const device = unwrap(await apiQuiet.POST('/api/push/devices', { body }))
    if (started !== generation) {
      // After a logout the server can refuse this; the app forgets either way.
      await deleteDevice(device.id).catch(() => {})
      await app()?.off()
      return
    }
    putInList(device)
    if ((await app()?.registered(device.id)) !== true) problem.value = { kind: 'failed' }
  }

  /**
   * Brings the phone and the server into line: a new address is sent, and a phone that the server
   * no longer has is switched off. A server that does not answer changes nothing. `withList`
   * reads the server's list also when the phone is off.
   */
  function check(withList = false): Promise<void> {
    return serial(async () => {
      const started = generation
      const state = app() === null ? null : await readPhone()
      const registered = state !== null && (state.on || state.registration !== null)
      if (!withList && !registered) return
      const info = await loadList()
      if (info === null || !registered || started !== generation) return
      const otherKey = state.publicKey !== null && state.publicKey !== info.public_key
      const gone = state.on && !info.devices.some((device) => device.id === state.device)
      if (otherKey || gone) {
        await forget()
      } else if (state.registration !== null) {
        try {
          await send(state.registration, state.device, started)
          await readPhone()
        } catch (error) {
          if (!(error instanceof ApiError)) throw error
          if (!isRefusal(error)) return
          problem.value = { kind: 'refused', detail: described(error) }
          await forget()
        }
      }
    })
  }

  function turnOn(way: string): Promise<void> {
    if (working.value !== null) return Promise.resolve()
    working.value = 'on'
    problem.value = null
    return serial(async () => {
      const started = generation
      const wasOn = phone.value?.on === true
      const info = await loadList()
      const phoneApp = app()
      if (phoneApp === null) return
      if (info === null) {
        problem.value = { kind: 'refused', detail: listError.value ?? '' }
        return
      }
      const result = await phoneApp.turnOn(info.public_key, way)
      if (started !== generation) {
        if (result.ok) await phoneApp.off()
        return
      }
      if (!result.ok) {
        if (result.error !== 'cancelled') problem.value = { kind: result.error, way }
      } else {
        try {
          await send(result.registration, result.device, started)
        } catch (error) {
          // After a logout there is nobody to tell.
          if (started === generation) problem.value = { kind: 'refused', detail: described(error) }
          // A working registration stays through a lost connection: the next check sends it.
          if (!wasOn || isRefusal(error as ApiError)) await phoneApp.off()
        }
      }
      await readPhone()
    }).finally(() => (working.value = null))
  }

  function turnOff(): Promise<void> {
    if (working.value !== null) return Promise.resolve()
    working.value = 'off'
    problem.value = null
    generation += 1
    return serial(async () => {
      const state = (await readPhone()) ?? phone.value
      if (state?.device) {
        try {
          await deleteDevice(state.device)
        } catch (error) {
          problem.value = { kind: 'refused', detail: described(error) }
          return
        }
      }
      await forget()
    }).finally(() => (working.value = null))
  }

  /**
   * Before a logout: the server stops sending to this phone and the app forgets it. Neither a
   * server nor an app that fails holds up the logout.
   */
  async function leave(): Promise<void> {
    generation += 1
    const phoneApp = app()
    if (phoneApp === null) return
    leaving.value = true
    try {
      const state = (await phoneApp.state()) ?? phone.value
      if (state?.device) {
        await deleteDevice(state.device, AbortSignal.timeout(LEAVE_WAIT)).catch(() => {})
      }
      await phoneApp.off()
      phone.value = null
      problem.value = null
    } finally {
      leaving.value = false
    }
  }

  /** *Remove* in the list. */
  function remove(id: string): Promise<void> {
    return serial(async () => {
      try {
        await deleteDevice(id)
      } catch (error) {
        listError.value = described(error)
        return
      }
      if (phone.value?.device === id) await forget()
    })
  }

  /** *Send a test*. Returns why it could not be tried, or `null`. */
  async function sendTest(id: string): Promise<string | null> {
    try {
      const device = unwrap(
        await apiQuiet.POST('/api/push/devices/{device_id}/test', {
          params: { path: { device_id: id } },
        }),
      )
      putInList(device)
      return null
    } catch (error) {
      const why = described(error)
      const { code } = (error as ApiError).problem
      if (code === 'push.device_gone' || code === 'push.unknown_device') {
        dropFromList(id)
        if (phone.value?.device === id) await serial(forget)
      }
      return why
    }
  }

  return {
    list,
    listError,
    phone,
    working,
    problem,
    leaving,
    loadList,
    check,
    turnOn,
    turnOff,
    leave,
    remove,
    sendTest,
  }
})
