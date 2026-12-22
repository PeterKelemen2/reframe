import type { Locator, Page } from '@playwright/test'

import type { Preset } from '../../src/api/types'
import { changeSettings, openApp, openFile, readSettings } from '../support/app'
import { openFirstRun, withBuildMismatch, withoutFfmpeg } from '../support/ffmpeg'
import { expectNoSidewaysScroll } from '../support/phone'
import { expect, test } from '../support/test'

// The narrowest width of WCAG 1.4.10, two common phones, and a phone on its side.
const SIZES = [
  { width: 320, height: 640 },
  { width: 360, height: 800 },
  { width: 412, height: 839 },
  { width: 780, height: 360 },
]

/** Runs `check` at each size; the page is left at the last one. */
async function atEverySize(page: Page, check: (where: string) => Promise<void>): Promise<void> {
  for (const size of SIZES) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await page.setViewportSize(size)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one size after the other
    await check(`${size.width}×${size.height}`)
  }
}

/** Scrolls to the control, and checks that a tap would reach it. */
async function expectReachable(control: Locator): Promise<void> {
  await control.scrollIntoViewIfNeeded()
  await expect(control).toBeInViewport({ ratio: 1 })
  await control.tap({ trial: true })
}

/** A page that scrolls as a whole takes the bar at the bottom out of sight. */
async function expectBarAtBottom(page: Page): Promise<void> {
  const height = page.viewportSize()!.height
  await expect
    .poll(async () => {
      const box = await page.locator('.nav-bar').boundingBox()
      return box === null ? null : Math.round(box.y + box.height)
    })
    .toBe(height)
}

async function openView(page: Page, view: string): Promise<void> {
  const bar = page.locator('.nav-bar')
  if (view === 'queue') {
    await bar.getByRole('link', { name: 'Queue' }).tap()
  } else {
    await bar.getByRole('button', { name: 'More' }).tap()
    await page.locator(`.nav-sheet [data-view="${view}"]`).tap()
    await expect(page.locator('.nav-sheet')).toHaveCount(0)
  }
  await expect(page.locator(`main[data-view="${view}"]`)).toBeVisible()
}

async function addJob(page: Page): Promise<void> {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await page.locator('.status-bar__add').tap()
  await expect(page.locator('.p-toast-message')).not.toHaveCount(0)
}

// The jobs below the header have their own tests.
const HIDE_JOBS = '.queue-view__body { display: none !important }'

test('the queue controls and When done fit a phone', async ({ page }) => {
  await addJob(page)
  await openView(page, 'queue')
  await page.addStyleTag({ content: HIDE_JOBS })
  const whenDone = page.locator('[data-field="when-done"]')
  await expect(whenDone).toBeVisible()
  await atEverySize(page, async (where) => {
    await expectNoSidewaysScroll(page, `the queue's header at ${where}`)
    await expectReachable(page.locator('.queue-controls [data-action="start"]'))
    await expectReachable(page.locator('.queue-controls [data-action="cancel-all"]'))
    await expectReachable(whenDone)
    // The choice must not be cut to a few letters.
    const label = whenDone.locator('.p-select-label')
    await expect
      .poll(() =>
        label.evaluate((e) => Reflect.get(e, 'scrollWidth') - Reflect.get(e, 'clientWidth')),
      )
      .toBeLessThanOrEqual(0)
  })
})

test('the job log takes the whole screen of a phone', async ({ page }) => {
  await addJob(page)
  await openView(page, 'queue')
  // A job that has run has a log.
  await page.locator('.queue-controls [data-action="start"]').tap()
  const done = page.locator('[data-job][data-state="done"]')
  await expect(done).toHaveCount(1, { timeout: 60_000 })
  await done.locator('[data-action="log"]').tap()
  await page.addStyleTag({ content: HIDE_JOBS })
  const drawer = page.locator('[data-component="job-log"]')
  await expect(drawer).toBeVisible()
  await atEverySize(page, async (where) => {
    const { width, height } = page.viewportSize()!
    await expectNoSidewaysScroll(page, `the job log at ${where}`)
    await expect.poll(async () => (await drawer.boundingBox())?.width).toBe(width)
    await expectReachable(drawer.getByRole('button', { name: 'Close' }))
    await expectReachable(drawer.locator('[data-action="copy"]'))
    // The lines end at the bottom of the screen, not above it or below it.
    const gap = async () => {
      const box = await drawer.locator('.job-log__scroller').boundingBox()
      return box === null ? null : height - box.y - box.height
    }
    await expect.poll(gap).toBeGreaterThanOrEqual(0)
    await expect.poll(gap).toBeLessThan(32)
  })
})

test('Activity fits a phone, with each line under its time', async ({ page }) => {
  await addJob(page)
  await openView(page, 'activity')
  const entries = page.locator('.activity-view__entry')
  await expect(entries).not.toHaveCount(0)
  await atEverySize(page, async (where) => {
    await expectNoSidewaysScroll(page, `Activity at ${where}`)
    await expectReachable(page.getByRole('button', { name: 'Tasks' }))
    await expectReachable(page.locator('[data-action="clear"]'))
    // Below the time, the text has the width of the line.
    const text = await entries.first().locator('[data-field="text"]').boundingBox()
    const time = await entries.first().locator('time').boundingBox()
    expect(text!.y).toBeGreaterThanOrEqual(time!.y + time!.height - 1)
  })
})

const LONG_NAME = 'Anime_Show_BluRay_2160p_HDR10_archive_master_with_every_language_and_commentary'

test('Presets fits a phone, and a tapped preset shows its details', async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/api/presets',
    async (route) => {
      const answer = await route.fetch()
      const list = (await answer.json()) as { presets: Preset[] }
      list.presets[0]!.name = LONG_NAME
      await route.fulfill({ response: answer, json: list })
    },
  )
  await openApp(page)
  await openView(page, 'presets')
  const first = page.locator('.preset-tree__preset').first()
  const heading = page.locator('.preset-details__name')
  await expect(first).toContainText(LONG_NAME)
  await atEverySize(page, async (where) => {
    await expectNoSidewaysScroll(page, `Presets at ${where}`)
    // The name wraps: an ellipsis would hide the end of it.
    const name = first.locator('.preset-tree__name')
    await expect
      .poll(() =>
        name.evaluate((e) => Reflect.get(e, 'scrollWidth') - Reflect.get(e, 'clientWidth')),
      )
      .toBeLessThanOrEqual(0)
    // The first preset is far above the details: the tap has to bring them into sight.
    await first.scrollIntoViewIfNeeded()
    await first.tap()
    await expect(heading).toBeInViewport({ ratio: 0.9 })
    await expect(heading).toHaveText(LONG_NAME)
    await expectReachable(page.locator('.preset-details__duplicate'))
    await expectBarAtBottom(page)
  })
})

const SECTIONS = [
  'tools',
  'encoders',
  'output',
  'languages',
  'preview',
  'queue',
  'appearance',
  'diagnostics',
]

test('Settings fits a phone, and every link shows its section', async ({ page, request }) => {
  const before = await readSettings(request)
  try {
    await changeSettings(request, [
      { op: 'replace', path: '/languages/favourites', value: ['eng', 'por-BR', 'zh-Hant'] },
    ])
    // A reason with a path, as a driver error has.
    await withBuildMismatch(page)
    await openApp(page)
    await openView(page, 'settings')
    await expect(page.locator('[data-section="diagnostics"]')).toBeAttached()
    await atEverySize(page, async (where) => {
      for (const section of SECTIONS) {
        const link = page.locator(`[data-section-link="${section}"]`)
        // oxlint-disable-next-line eslint/no-await-in-loop -- one section after the other
        await link.tap()
        // oxlint-disable-next-line eslint/no-await-in-loop -- one section after the other
        await expect(page.locator(`[data-section="${section}"] h2`)).toBeInViewport()
        // oxlint-disable-next-line eslint/no-await-in-loop -- one section after the other
        await expectBarAtBottom(page)
      }
      await expectNoSidewaysScroll(page, `Settings at ${where}`)
      // The nav is one row, so the sections have most of the height.
      const nav = await page.locator('.settings-view__nav').boundingBox()
      expect(nav!.height).toBeLessThan(64)
      // A language's name is not squeezed by its buttons.
      const name = page.locator('[data-field="favourites"] .language-list__text').first()
      const box = await name.boundingBox()
      expect(box!.width).toBeGreaterThanOrEqual(110)
      await expectReachable(page.locator('[data-action="copy-diagnostics"]'))
    })
  } finally {
    await changeSettings(request, [
      { op: 'replace', path: '/languages/favourites', value: before.languages?.favourites ?? [] },
    ])
  }
})

test('the first-run screen fits a phone and scrolls to its buttons', async ({ page }) => {
  await withoutFfmpeg(page)
  await openFirstRun(page)
  await page.locator('[data-build="default"] details summary').tap()
  await atEverySize(page, async (where) => {
    await expectNoSidewaysScroll(page, `the first-run screen at ${where}`)
    await expectReachable(page.locator('.first-run__check'))
    await expectBarAtBottom(page)
    // An address is not a column of a few letters.
    const url = await page.locator('[data-field="archive-url"]').boundingBox()
    expect(url!.width).toBeGreaterThan(150)
  })
})

test('the login form fits a phone and stays above the keyboard', async ({ page }) => {
  await page.goto('/')
  const submit = page.locator('.login-screen__submit')
  await expect(submit).toBeVisible()
  await atEverySize(page, async (where) => {
    await expectNoSidewaysScroll(page, `the login screen at ${where}`)
    await expectReachable(submit)
  })
  // An on-screen keyboard covers about the lower half of a phone held upright.
  await page.setViewportSize({ width: 412, height: 839 })
  await page.evaluate(() => Reflect.get(globalThis, 'scrollTo').call(globalThis, 0, 0))
  const box = await submit.boundingBox()
  expect(box!.y + box!.height).toBeLessThan(839 / 2)
})

test('the screen of an unreachable server fits a phone', async ({ page }) => {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => route.abort(),
  )
  await page.goto('/')
  const screen = page.locator('.boot-screen[data-phase="offline"]')
  await expect(screen).toBeVisible()
  await atEverySize(page, async (where) => {
    await expectNoSidewaysScroll(page, `the offline screen at ${where}`)
    await expect(screen.locator('.boot-screen__text')).toBeInViewport({ ratio: 1 })
  })
})
