/** The push requests. An answer of an app of another version can lack any field. */
import type {
  AppPush,
  PhoneState,
  PushError,
  PushRegistration,
  PushTurnedOn,
  PushWay,
} from '../types'
import type { Bridge, Message } from './bridge'

export const STATE_TIMEOUT = 5_000
/** Longer than the app's own minute: before it, the user may read Android's question. */
export const TURN_ON_TIMEOUT = 5 * 60_000
export const REQUEST_TIMEOUT = 10_000

const ERRORS: readonly string[] = [
  'permission_denied',
  'permission_blocked',
  'no_service',
  'no_answer',
  'failed',
  'busy',
  'cancelled',
] satisfies PushError[]

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

function registrationOf(value: unknown): PushRegistration | null {
  if (typeof value !== 'object' || value === null) return null
  const { name, endpoint, p256dh, auth } = value as Message
  if (typeof name !== 'string' || typeof endpoint !== 'string') return null
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return null
  return { name, endpoint, p256dh, auth }
}

function waysOf(value: unknown): PushWay[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((way: unknown) => {
    const { id, name } = (typeof way === 'object' && way !== null ? way : {}) as Message
    return typeof id === 'string' ? [{ id, name: textOrNull(name) }] : []
  })
}

export function createPush(bridge: Bridge): AppPush {
  return {
    async state(): Promise<PhoneState | null> {
      const answer = await bridge.request('pushState', {}, STATE_TIMEOUT)
      if (!answer.ok) return null
      return {
        on: answer.on === true,
        device: textOrNull(answer.device),
        publicKey: textOrNull(answer.publicKey),
        way: textOrNull(answer.way),
        ways: waysOf(answer.ways),
        registration: registrationOf(answer.registration),
      }
    },

    async turnOn(publicKey, way): Promise<PushTurnedOn> {
      const answer = await bridge.request('pushOn', { publicKey, way }, TURN_ON_TIMEOUT)
      if (!answer.ok) {
        const known = typeof answer.error === 'string' && ERRORS.includes(answer.error)
        return { ok: false, error: known ? (answer.error as PushError) : 'failed' }
      }
      const registration = registrationOf(answer.registration)
      if (registration === null) return { ok: false, error: 'failed' }
      return { ok: true, registration, device: textOrNull(answer.device) }
    },

    async registered(device) {
      return (await bridge.request('pushRegistered', { device }, REQUEST_TIMEOUT)).ok
    },

    async off() {
      return (await bridge.request('pushOff', {}, REQUEST_TIMEOUT)).ok
    },

    async openSettings() {
      return (await bridge.request('pushSettings', {}, REQUEST_TIMEOUT)).ok
    },
  }
}
