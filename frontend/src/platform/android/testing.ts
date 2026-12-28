/** A bridge that a test drives: it records what the page sends and answers as told. */
import type { NativeBridge } from './bridge'

export type Sent = Record<string, unknown> & { id?: number; type?: string }

type Reply = Record<string, unknown> | undefined

export class FakeNative implements NativeBridge {
  readonly sent: Sent[] = []
  onmessage: NativeBridge['onmessage'] = null
  private readonly answers = new Map<string, (message: Sent) => Reply | Promise<Reply>>()

  constructor(features?: string[]) {
    if (features !== undefined) this.on('hello', () => ({ ok: true, bridge: 1, features }))
  }

  /** Answers each request of `type` with what `answer` gives; `undefined` gives none. */
  on(type: string, answer: (message: Sent) => Reply | Promise<Reply>): this {
    this.answers.set(type, answer)
    return this
  }

  postMessage(text: string): void {
    const message = JSON.parse(text) as Sent
    this.sent.push(message)
    const answer = this.answers.get(message.type ?? '')
    if (answer === undefined || message.id === undefined) return
    void this.reply(message.id, answer(message))
  }

  private async reply(id: number, answer: Reply | Promise<Reply>): Promise<void> {
    const reply = await answer
    if (reply !== undefined) this.receive({ id, ...reply })
  }

  receive(message: unknown): void {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) })
  }

  of(type: string): Sent[] {
    return this.sent.filter((message) => message.type === type)
  }
}
