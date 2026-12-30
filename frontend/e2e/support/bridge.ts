/**
 * The Android app's side of the page's bridge (`window.reframeAndroid`), as the contract has it.
 * Each message of the page is checked, and what breaks the contract lands in `violations`.
 */
import { createECDH, randomBytes } from 'node:crypto'

import type { Page } from '@playwright/test'

export type Feature = 'back' | 'push' | 'save' | 'servers' | 'theme'

type Message = Record<string, unknown>

/** The feature of each message the page may send; `hello` needs none. */
const FEATURES: Record<string, Feature | null> = {
  hello: null,
  switchServer: 'servers',
  theme: 'theme',
  overlay: 'back',
  backDone: 'back',
  saveStart: 'save',
  saveChunk: 'save',
  saveEnd: 'save',
  pushState: 'push',
  pushOn: 'push',
  pushRegistered: 'push',
  pushOff: 'push',
  pushSettings: 'push',
}
const NOTICES = new Set(['theme', 'overlay', 'backDone'])
const CHUNK_LIMIT = 256 * 1024
/** Long enough that a page that does not wait for an answer sends its next message first. */
const ANSWER_DELAY = 30

export interface SavedFile {
  name: string
  mime: string
  bytes: Buffer
}

interface OpenFile {
  id: number
  name: string
  mime: string
  size: number
  parts: Buffer[]
  /** A chunk whose answer is on its way. */
  writing: boolean
}

export interface FakeAppOptions {
  features?: Feature[]
  /** Where the phone's push address points: a push service of the test. */
  pushService: string
}

export class FakeApp {
  /** Every message of the page, in order. */
  readonly messages: Message[] = []
  readonly violations: string[] = []
  readonly saved: SavedFile[] = []
  /** What the next `saveStart` answers instead of taking the file. */
  nextSave: 'cancelled' | 'busy' | 'failed' | null = null

  // The phone's state outlives a load of the page, as the app's storage does.
  on = false
  device: string | null = null
  publicKey: string | null = null
  way: string | null = null
  ways = [{ id: 'google' }, { id: 'io.heckel.ntfy', name: 'ntfy' }]
  /** Whether the server lacks the address: `pushState` then gives the registration. */
  pending = false

  private readonly registration: Message
  private lastId = 0
  private greeted = false
  private overlay = false
  private backs = 0
  private file: OpenFile | null = null
  private nextFile = 0

  constructor(
    private readonly page: Page,
    private readonly options: FakeAppOptions,
  ) {
    const keys = createECDH('prime256v1')
    this.registration = {
      name: 'Redmi 12',
      endpoint: `${options.pushService}/send/phone`,
      p256dh: keys.generateKeys().toString('base64url'),
      auth: randomBytes(16).toString('base64url'),
    }
  }

  private get features(): Feature[] {
    return this.options.features ?? ['back', 'push', 'save', 'servers', 'theme']
  }

  /** Puts the bridge on every page of the tab. Call it before the first `goto`. */
  async install(): Promise<void> {
    await this.page.exposeFunction('reframeBridgeSend', (text: unknown) => this.receive(text))
    await this.page.addInitScript(() => {
      const send = Reflect.get(globalThis, 'reframeBridgeSend') as (text: string) => void
      Reflect.set(globalThis, 'reframeAndroid', {
        onmessage: null,
        postMessage: (text: string) => send(text),
      })
    })
  }

  of(type: string): Message[] {
    return this.messages.filter((message) => message.type === type)
  }

  /** A notice of the app. */
  async notice(type: 'back' | 'open' | 'pushChanged', fields: Message = {}): Promise<void> {
    if (type === 'back') this.backs += 1
    await this.send({ type, ...fields })
  }

  private async send(message: Message): Promise<void> {
    await this.page.evaluate((text) => {
      const bridge = Reflect.get(globalThis, 'reframeAndroid') as {
        onmessage: ((event: { data: string }) => void) | null
      }
      bridge.onmessage?.({ data: text })
    }, JSON.stringify(message))
  }

  private broken(why: string, message: unknown): void {
    this.violations.push(`${why}: ${JSON.stringify(message).slice(0, 200)}`)
  }

  private check(condition: boolean, why: string, message: Message): boolean {
    if (!condition) this.broken(why, message)
    return condition
  }

  private receive(text: unknown): void {
    if (typeof text !== 'string') return this.broken('not a string', text)
    let message: Message
    try {
      message = JSON.parse(text) as Message
    } catch {
      return this.broken('not JSON', text)
    }
    if (typeof message !== 'object' || message === null || Array.isArray(message)) {
      return this.broken('not an object', message)
    }
    this.messages.push(message)
    const { type, id } = message
    if (typeof type !== 'string' || !Object.hasOwn(FEATURES, type)) {
      return this.broken('unknown type', message)
    }
    if (type === 'hello') {
      // A page that was loaded again starts anew; an open file is dropped with the old page.
      this.lastId = 0
      this.overlay = false
      this.backs = 0
      this.file = null
      this.greeted = false
      this.check(message.bridge === 1, 'hello without bridge 1', message)
    } else {
      this.check(this.greeted, 'before the answer to hello', message)
      this.check(this.features.includes(FEATURES[type]!), 'a feature not offered', message)
    }
    if (NOTICES.has(type)) {
      this.check(id === undefined, 'a notice with an id', message)
      this.notified(type, message)
    } else {
      const fresh = typeof id === 'number' && id > this.lastId
      if (!this.check(fresh, 'a request without a new id', message)) return
      this.lastId = id as number
      this.requested(type, message)
    }
  }

  private notified(type: string, message: Message): void {
    if (type === 'theme') {
      this.check(typeof message.dark === 'boolean', 'theme without dark', message)
    } else if (type === 'overlay') {
      this.check(typeof message.open === 'boolean', 'overlay without open', message)
      this.check(message.open !== this.overlay, 'overlay without a change', message)
      this.overlay = message.open === true
    } else {
      this.check(typeof message.handled === 'boolean', 'backDone without handled', message)
      this.check(this.backs > 0, 'backDone without a back', message)
      this.backs -= 1
    }
  }

  private answer(message: Message, fields: Message, ok = true): void {
    setTimeout(() => {
      if (message.type === 'hello') this.greeted = true
      // The page can be gone by now.
      void this.send({ id: message.id, ok, ...fields }).catch(() => {})
    }, ANSWER_DELAY)
  }

  private refuse(message: Message, error: string): void {
    this.answer(message, { error }, false)
  }

  private requested(type: string, message: Message): void {
    switch (type) {
      case 'hello':
        return this.answer(message, { bridge: 1, app: '0.14.0', features: this.features })
      case 'switchServer':
      case 'pushSettings':
        return this.answer(message, {})
      case 'saveStart':
        return this.saveStart(message)
      case 'saveChunk':
        return this.saveChunk(message)
      case 'saveEnd':
        return this.saveEnd(message)
      case 'pushState':
        return this.answer(message, {
          on: this.on,
          device: this.device,
          publicKey: this.publicKey,
          way: this.way,
          ways: this.ways,
          registration: this.pending ? this.registration : null,
        })
      case 'pushOn': {
        const { publicKey, way } = message
        const key = typeof publicKey === 'string' ? Buffer.from(publicKey, 'base64url') : null
        this.check(key?.length === 65, "pushOn without the server's key", message)
        this.check(
          this.ways.some((known) => known.id === way),
          'pushOn with a way the phone does not have',
          message,
        )
        this.publicKey = publicKey as string
        this.way = way as string
        this.pending = true
        return this.answer(message, { registration: this.registration, device: this.device })
      }
      case 'pushRegistered':
        this.check(typeof message.device === 'string', 'pushRegistered without a device', message)
        this.check(this.pending, 'pushRegistered without a registration', message)
        this.on = true
        this.pending = false
        this.device = message.device as string
        return this.answer(message, {})
      case 'pushOff':
        this.on = false
        this.pending = false
        this.device = null
        return this.answer(message, {})
    }
  }

  private saveStart(message: Message): void {
    const { name, mime, size } = message
    const plain = typeof name === 'string' && name !== '' && !/[/\\]/.test(name)
    this.check(plain, 'saveStart without a file name', message)
    this.check(typeof mime === 'string' && !mime.includes(';'), 'a mime type', message)
    this.check(Number.isInteger(size) && (size as number) >= 0, 'saveStart without size', message)
    this.check(this.file === null, 'saveStart while a file is open', message)
    const refusal = this.nextSave
    this.nextSave = null
    if (refusal !== null) return this.refuse(message, refusal)
    this.nextFile += 1
    this.file = {
      id: this.nextFile,
      name: name as string,
      mime: mime as string,
      size: size as number,
      parts: [],
      writing: false,
    }
    this.answer(message, { file: this.file.id })
  }

  private saveChunk(message: Message): void {
    const file = this.file
    if (!this.check(file !== null && message.file === file.id, 'a chunk of no file', message)) {
      return this.refuse(message, 'failed')
    }
    const { data } = message
    const text = typeof data === 'string' ? data : ''
    this.check(text.length > 0 && text.length <= CHUNK_LIMIT, 'the size of a chunk', message)
    const bytes = Buffer.from(text, 'base64')
    this.check(bytes.toString('base64') === text, 'a chunk that is not base64', message)
    this.check(!file!.writing, 'a chunk before the answer to the one before', message)
    file!.writing = true
    file!.parts.push(bytes)
    setTimeout(() => (file!.writing = false), ANSWER_DELAY)
    this.answer(message, {})
  }

  private saveEnd(message: Message): void {
    const file = this.file
    if (!this.check(file !== null && message.file === file.id, 'the end of no file', message)) {
      return this.refuse(message, 'failed')
    }
    this.check(!file!.writing, 'saveEnd before the answer to a chunk', message)
    this.file = null
    const bytes = Buffer.concat(file!.parts)
    if (!this.check(bytes.length === file!.size, 'a file of another size', message)) {
      return this.refuse(message, 'failed')
    }
    this.saved.push({ name: file!.name, mime: file!.mime, bytes })
    this.answer(message, {})
  }
}
