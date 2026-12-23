import type { CDPSession, Locator, Page } from '@playwright/test'

export type Point = readonly [x: number, y: number]

/** The middle of an element, for a finger. */
export async function middle(target: Locator): Promise<Point> {
  const box = await target.boundingBox()
  if (box === null) throw new Error('the element has no box')
  return [box.x + box.width / 2, box.y + box.height / 2]
}

/**
 * Fingers on the screen, through Chromium's own input: the browser scrolls and zooms where the
 * page allows it, as on a phone, so a drag that the page does not take moves the page. WebKit has
 * nothing like it: use `onlyChromium` there.
 */
export class Fingers {
  private down: Point[] = []

  private constructor(
    private readonly page: Page,
    private readonly session: CDPSession,
  ) {}

  static async on(page: Page): Promise<Fingers> {
    return new Fingers(page, await page.context().newCDPSession(page))
  }

  private async send(type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel') {
    const touchPoints =
      type === 'touchEnd' || type === 'touchCancel'
        ? []
        : this.down.map(([x, y], id) => ({ x, y, id }))
    await this.session.send('Input.dispatchTouchEvent', { type, touchPoints })
  }

  /** Puts one more finger on the screen. */
  async press(at: Point): Promise<void> {
    this.down.push(at)
    await this.send('touchStart')
  }

  /** Moves a finger there in steps, as the screen reports them. */
  async move(to: Point, finger = 0): Promise<void> {
    const [x, y] = this.down[finger]!
    const steps = 8
    for (let step = 1; step <= steps; step += 1) {
      const part = step / steps
      this.down[finger] = [x + (to[0] - x) * part, y + (to[1] - y) * part]
      // oxlint-disable-next-line eslint/no-await-in-loop -- one move after the other
      await this.send('touchMove')
      // oxlint-disable-next-line eslint/no-await-in-loop -- a frame each: a flick would scroll on
      await this.page.waitForTimeout(16)
    }
  }

  async lift(): Promise<void> {
    this.down = []
    await this.send('touchEnd')
  }

  /** The system takes the touch: a call, a gesture at the edge of the screen. */
  async cancel(): Promise<void> {
    this.down = []
    await this.send('touchCancel')
  }

  async drag(from: Point, to: Point): Promise<void> {
    await this.press(from)
    await this.move(to)
    // Without a rest the browser goes on scrolling by itself.
    await this.page.waitForTimeout(80)
    await this.lift()
  }

  async tap(at: Point): Promise<void> {
    await this.press(at)
    await this.lift()
  }
}
