import type { Page } from '@playwright/test'

import { choosePreset, editSeason, showTab } from '../a11y/steps'
import { openApp, openFile, waitForStore } from '../support/app'
import { expectNoSidewaysScroll, isPhone, showPart } from '../support/phone'
import { expect, test } from '../support/test'

const PORTRAIT = { width: 360, height: 740 }
const ON_ITS_SIDE = { width: 740, height: 360 }
const DESKTOP = { width: 1280, height: 800 }

const SCROLLERS = {
  sources: '.sources-panel',
  edit: '.editor-tabs__panels',
  preview: '.preview-panel__content',
} as const
type Part = keyof typeof SCROLLERS
const PARTS = Object.keys(SCROLLERS) as Part[]

const box = (page: Page, part: Part) =>
  page.locator({ sources: '.sources-panel', edit: '.editor-tabs', preview: '.preview-panel' }[part])

const pressed = (page: Page) => page.locator('.workspace-parts [aria-pressed="true"]')

/** What has the focus: whether it can be seen, and its text or label. */
function focused(page: Page): Promise<{ shown: boolean; name: string }> {
  return page.evaluate(() => {
    // This file is type-checked without the DOM library.
    interface Node {
      tagName: string
      textContent: string | null
      getAttribute(name: string): string | null
      closest(selector: string): Node | null
    }
    const doc = Reflect.get(globalThis, 'document') as { activeElement: Node | null }
    const active = doc.activeElement
    return {
      shown: active !== null && active.tagName !== 'BODY' && active.closest('[inert]') === null,
      name: active?.getAttribute('aria-label') ?? active?.textContent?.trim() ?? '',
    }
  })
}

/** Turns the phone and turns it back, then the same with a desktop's window. */
async function turnAndResize(page: Page, check: (layout: string) => Promise<void>): Promise<void> {
  const steps = [
    ['on its side', ON_ITS_SIDE, true],
    ['upright again', PORTRAIT, true],
    ['as wide as a desktop', DESKTOP, false],
    ['narrow again', PORTRAIT, true],
  ] as const
  for (const [layout, size, phone] of steps) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one layout after the other
    await page.setViewportSize(size)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one layout after the other
    await expect.poll(() => isPhone(page)).toBe(phone)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one layout after the other
    await check(layout)
  }
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PORTRAIT)
  await openApp(page)
})

test('one part shows at a time: the sources, and the editor once a file is open', async ({
  page,
}) => {
  await expect(pressed(page)).toHaveText('Sources')
  await expect(page.locator('[data-part="edit"]')).toBeDisabled()
  await expect(page.locator('[data-part="preview"]')).toBeDisabled()
  // One tray under all three, though two are disabled.
  const trays = await page.locator('.workspace-parts .p-togglebutton').evaluateAll((buttons) => {
    // This file is type-checked without the DOM library.
    const style = Reflect.get(globalThis, 'getComputedStyle') as (node: unknown) => {
      backgroundColor: string
    }
    return buttons.map((button) => style(button).backgroundColor)
  })
  expect(trays).toHaveLength(3)
  expect(new Set(trays).size).toBe(1)

  await page.locator('[data-action="open-files"]').tap()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('[data-name="multitrack.mkv"]').tap()
  await browser.locator('[data-action="confirm"]').tap()
  await expect(pressed(page)).toHaveText('Edit')
  // The focus was on Open files…, which is hidden now.
  await expect.poll(() => focused(page)).toEqual({ shown: true, name: 'Summary' })

  for (const part of PARTS) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
    await page.locator(`[data-part="${part}"]`).tap()
    for (const other of PARTS) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
      await expect(box(page, other)).toBeVisible({ visible: other === part })
    }
    // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
    expect((await focused(page)).shown).toBe(true)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
    await expect(page.locator('.validation-summary')).toBeInViewport({ ratio: 1 })
    // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
    await expect(page.locator('.status-bar__add')).toBeInViewport({ ratio: 1 })
  }

  // The file that is open already.
  await showPart(page, 'sources')
  await page.getByRole('treeitem').first().tap()
  await expect(pressed(page)).toHaveText('Edit')

  await showPart(page, 'sources')
  await page.locator('[data-action="source-menu"]').tap()
  await page.getByRole('menuitem', { name: 'Remove' }).tap()
  await page.locator('[data-action="confirm-remove"]').tap()
  await expect(page.getByRole('treeitem')).toHaveCount(0)
  await expect(pressed(page)).toHaveText('Sources')
  await expect(page.locator('[data-part="edit"]')).toBeDisabled()
})

test('a season folder opens in the editor, with its banner and its matrix', async ({ page }) => {
  await editSeason(page)
  await expect(pressed(page)).toHaveText('Edit')
  await expect(page.locator('.group-banner__switcher')).toBeInViewport({ ratio: 1 })
  await page.locator('[data-action="check-group"]').tap()
  await expect(page.locator('.matrix-dialog')).toBeVisible()
})

test('a shortcut for a tab shows the editor, with the focus on the tab', async ({ page }) => {
  await openFile(page, 'multitrack.mkv')
  await showPart(page, 'preview')
  await page.keyboard.press('ControlOrMeta+1')
  await expect(pressed(page)).toHaveText('Edit')
  await expect.poll(() => focused(page)).toEqual({ shown: true, name: 'Summary' })
})

test('the header is slim, and no part is wider than the screen', async ({ page }) => {
  const sizes = [{ width: 320, height: 640 }, PORTRAIT, { width: 780, height: 360 }]
  const fits = async (part: Part): Promise<void> => {
    await showPart(page, part)
    for (const size of sizes) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await page.setViewportSize(size)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
      await expectNoSidewaysScroll(page, `${part} at ${size.width} px`)
    }
  }
  const height = async (selector: string) => (await page.locator(selector).boundingBox())!.height

  await editSeason(page)
  await choosePreset(page, 'h265-nvenc-1080p')
  await fits('sources')
  await fits('edit')
  // Beside the switch: one row on its side, two upright.
  expect(await height('.workspace__header')).toBeLessThan(60)
  await page.setViewportSize(PORTRAIT)
  await expect.poll(() => height('.workspace__header')).toBeLessThan(130)
  expect(await height('.status-bar')).toBeLessThan(60)

  await fits('preview')
})

test("a part's name stands clear of its button's edges on a phone on its side", async ({
  page,
}) => {
  // In the header's one row, the switch is only as wide as its names.
  await page.setViewportSize({ width: 894, height: 392 })
  const room = () =>
    page.locator('.workspace-parts .p-togglebutton-content').evaluateAll((contents) =>
      contents.map((content) => {
        // This file is type-checked without the DOM library.
        interface Box {
          getBoundingClientRect(): { left: number; right: number }
          querySelector(selector: string): Box
        }
        const outer = (content as unknown as Box).getBoundingClientRect()
        const label = (content as unknown as Box).querySelector('.p-togglebutton-label')
        const inner = label.getBoundingClientRect()
        return Math.min(inner.left - outer.left, outer.right - inner.right)
      }),
    )
  await expect.poll(async () => Math.min(...(await room()))).toBeGreaterThanOrEqual(3.5)
})

test('an edit and the open tab stay, and so does text that is half typed', async ({ page }) => {
  await openFile(page, 'multitrack.mkv')
  await showTab(page, 'Tags')
  const title = page.locator('[data-tag="title"] input')
  await title.fill('Half a ti')

  await turnAndResize(page, async (layout) => {
    await expect(title, layout).toHaveValue('Half a ti')
    await expect(title, layout).toBeFocused()
    await expect(page.getByRole('tab', { name: 'Tags' }), layout).toBeInViewport({ ratio: 0.9 })
  })
  await page.keyboard.type('tle')
  await waitForStore(page, 'editor', 'job.tags.title', 'Half a title')

  // This field writes only when it loses the focus.
  await showPart(page, 'preview')
  const seek = page.locator('.preview-panel [data-field="seek"] input')
  await seek.fill('1.2')
  await turnAndResize(page, async (layout) => {
    await expect(seek, layout).toHaveValue('1.2')
  })
  await showPart(page, 'edit')
  await expect(title).toHaveValue('Half a title')
  await expect(page.getByRole('tab', { name: 'Tags' })).toHaveAttribute('aria-selected', 'true')
  await showPart(page, 'preview')
  await expect(seek).toHaveValue('1.2')
})

// The Video tab scrolls inside itself, above its command.
for (const [tab, scroller] of [
  ['Summary', '.editor-tabs__panels'],
  ['Video', '.video-tab__content'],
] as const)
  test(`each part keeps its place, with ${tab} open, while the others show and when the window changes`, async ({
    page,
  }) => {
    await editSeason(page)
    await showTab(page, tab)
    const scrollers = { ...SCROLLERS, edit: scroller }
    await expect(page.locator(scroller)).toBeVisible()
    await expect(page.locator(scroller).locator('section, .rf-card').last()).toBeVisible()

    const top = (part: Part) => page.locator(scrollers[part]).evaluate((node) => node.scrollTop)
    const left: Partial<Record<Part, number>> = {}
    for (const part of PARTS) {
      // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
      await showPart(page, part)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
      await page.locator(scrollers[part]).evaluate((node) => {
        node.scrollTop = 150
      })
      // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
      await expect.poll(() => top(part), { message: `${part} scrolls` }).toBeGreaterThan(100)
      // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
      left[part] = await top(part)
    }

    const check = async (when: string): Promise<void> => {
      for (const part of PARTS) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
        await showPart(page, part)
        // A pixel or two: the places are fractions of an element's height.
        // oxlint-disable-next-line eslint/no-await-in-loop -- one part after the other
        await expect
          .poll(async () => Math.abs((await top(part)) - left[part]!), {
            message: `${part} ${when}`,
          })
          .toBeLessThanOrEqual(3)
      }
    }
    await check('after the switch')
    await turnAndResize(page, async (layout) => {
      if (layout.endsWith('again')) await check(layout)
    })
  })

test('removing the shown episode stays in Sources, with the focus on the next one', async ({
  page,
}) => {
  await editSeason(page)
  await showPart(page, 'sources')
  const episodes = page.locator('.sources-panel__tree [aria-level="2"]')
  const second = await episodes.nth(1).getAttribute('data-key')
  await waitForStore(page, 'editor', 'loading', false)
  await episodes.first().locator('[data-action="source-menu"]').tap()
  await page.getByRole('menuitem', { name: 'Remove' }).tap()
  await page.locator('[data-action="confirm-remove"]').tap()
  await expect(episodes).toHaveCount(11)
  // The group goes on with its next episode.
  await waitForStore(page, 'editor', 'target.sourceId', second!.replace('source:', ''))
  await expect(pressed(page)).toHaveText('Sources')
  await expect(page.locator(`[data-key="${second}"]`)).toBeFocused()
})

test('a file that opens slowly does not take back the part chosen since', async ({ page }) => {
  await openFile(page, 'letterbox.mkv')
  await openFile(page, 'multitrack.mkv')
  let answer: () => void
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route('**/api/jobs/draft', async (route) => {
    await held
    await route.continue()
  })
  await showPart(page, 'sources')
  await page.getByRole('treeitem', { name: 'letterbox' }).tap()
  await showPart(page, 'preview')
  answer!()
  await waitForStore(page, 'editor', 'loading', false)
  await expect(page.locator('[data-field="title"]')).toHaveText('letterbox.mkv')
  await expect(pressed(page)).toHaveText('Preview')
  // Without another choice it shows the editor.
  await showPart(page, 'sources')
  await page.getByRole('treeitem', { name: 'multitrack' }).tap()
  await expect(pressed(page)).toHaveText('Edit')
})

test('the field that is typed in stays on the screen when the phone is turned', async ({
  page,
}) => {
  await openFile(page, 'multitrack.mkv')
  await showTab(page, 'Tags')
  const field = page.locator('[data-tag] input').nth(6)
  // At the lower edge, where the content at the upper edge leaves no room for it on the side.
  await field.evaluate((node) => {
    const scroll = Reflect.get(node, 'scrollIntoView') as (options: object) => void
    scroll.call(node, { block: 'end' })
  })
  await field.tap()
  await expect(field).toBeInViewport({ ratio: 0.95 })
  await page.setViewportSize(ON_ITS_SIDE)
  await expect(field).toBeFocused()
  await expect(field).toBeInViewport({ ratio: 0.95 })
  await page.setViewportSize(PORTRAIT)
  await expect(field).toBeInViewport({ ratio: 0.95 })
})

test('a request on its way is not stopped, and not sent twice', async ({ page }) => {
  await openFile(page, 'multitrack.mkv')
  let asked = 0
  let dropped = 0
  let answer: () => void
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route('**/api/preview/render', async (route) => {
    asked += 1
    await held
    await route.continue()
  })
  page.on('requestfailed', (request) => {
    if (request.url().endsWith('/api/preview/render')) dropped += 1
  })

  await showPart(page, 'preview')
  await page.locator('[data-field="view-mode"]').getByRole('button', { name: 'Output' }).tap()
  await expect(page.locator('.preview-panel [data-state="rendering"]')).toBeVisible()
  await expect.poll(() => asked).toBe(1)

  await showPart(page, 'edit')
  await showPart(page, 'sources')
  await turnAndResize(page, async () => undefined)
  answer!()
  await showPart(page, 'preview')
  await expect(page.locator('.preview-panel [data-field="output"]')).toBeVisible()
  expect({ asked, dropped }).toEqual({ asked: 1, dropped: 0 })
})
