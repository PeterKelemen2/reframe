/**
 * The messages between the page and the Android app that shows it, over `window.reframeAndroid`.
 * A request has an `id` and gets one answer; a notice has none. A message that is not understood
 * is ignored.
 */
import { shallowRef } from 'vue'

/** What Android's `addWebMessageListener` puts on `window`. */
export interface NativeBridge {
  postMessage(message: string): void
  onmessage: ((event: { data: unknown }) => void) | null
}

export type Message = Record<string, unknown>

export type Answer = Message & { ok: boolean }

const PROTOCOL = 1

function parse(data: unknown): Message | null {
  if (typeof data !== 'string') return null
  try {
    const value: unknown = JSON.parse(data)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Message)
      : null
  } catch {
    // Not logged: it can hold a push address.
    return null
  }
}

export function createBridge(native: NativeBridge) {
  const features = shallowRef<ReadonlySet<string>>(new Set())
  const pending = new Map<number, (answer: Answer) => void>()
  const handlers = new Map<string, Set<(message: Message) => void>>()
  let lastId = 0

  function post(message: Message): boolean {
    try {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- no window's
      native.postMessage(JSON.stringify(message))
      return true
    } catch {
      return false
    }
  }

  // oxlint-disable-next-line unicorn/prefer-add-event-listener -- what the app's object takes
  native.onmessage = (event) => {
    const message = parse(event.data)
    if (message === null) return
    const { id, ok, type } = message
    if (typeof id === 'number' && typeof ok === 'boolean') {
      pending.get(id)?.(message as Answer)
    } else if (typeof type === 'string') {
      if (typeof id === 'number') post({ id, ok: false, error: 'unknown_type' })
      else for (const handler of handlers.get(type) ?? []) handler(message)
    }
  }

  /** Without a `timeout` the answer counts however late it comes. */
  function request(type: string, fields: Message = {}, timeout?: number): Promise<Answer> {
    const id = ++lastId
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      function done(answer: Answer): void {
        clearTimeout(timer)
        pending.delete(id)
        resolve(answer)
      }
      pending.set(id, done)
      if (timeout !== undefined) {
        timer = setTimeout(() => done({ ok: false, error: 'timeout' }), timeout)
      }
      if (!post({ id, type, ...fields })) done({ ok: false, error: 'failed' })
    })
  }

  function notify(type: string, fields: Message = {}): void {
    post({ type, ...fields })
  }

  function on(type: string, handler: (message: Message) => void): () => void {
    const of = handlers.get(type) ?? new Set()
    handlers.set(type, of.add(handler))
    return () => of.delete(handler)
  }

  async function hello(): Promise<void> {
    const answer = await request('hello', { bridge: PROTOCOL })
    const offered = answer.ok && Array.isArray(answer.features) ? answer.features : []
    features.value = new Set(offered.filter((feature) => typeof feature === 'string'))
  }
  void hello()

  return { features, request, notify, on }
}

export type Bridge = ReturnType<typeof createBridge>
