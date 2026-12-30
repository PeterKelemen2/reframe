import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { expect, test, type Page } from '@playwright/test'

import { checkPage, compareWithBefore, growWindow, prepareShot, stillPicture } from './capture'
import { SHOTS, unknownLooks } from './catalogue'
import { galleryPage } from './galleryPage'
import {
  keep,
  mergeRun,
  otherBrowser,
  pictureName,
  picturePath,
  readState,
  writeState,
} from './records'
import type { PictureRecord, State } from './types'

// The screenshot suite's own checks, each against a page or a folder made for it.

test.skip(({ browserName }) => browserName !== 'chromium', 'the pictures are Chromium’s')

const SHOT = SHOTS[0]!

/** A page with `html` that `prepareShot` has seen. */
async function open(page: Page, html: string): Promise<readonly string[]> {
  const messages = await prepareShot(page)
  await page.route('http://screens.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: `<!doctype html><body>${html}` }),
  )
  await page.goto('http://screens.test/')
  return messages
}

function record(id: string, change: Partial<PictureRecord> = {}): PictureRecord {
  return {
    id,
    group: 'Group',
    project: 'desktop',
    theme: 'light',
    status: 'new',
    width: 10,
    height: 10,
    cut: false,
    takenAt: '2026-12-30T10:00:00.000Z',
    commit: 'abc1234',
    dirty: false,
    browser: 'one',
    ...change,
  }
}

/** A folder with these records and a picture for each. */
function folderOf(records: PictureRecord[], beforeBrowser: string | null = null): string {
  const folder = mkdtempSync(join(tmpdir(), 'reframe-screens-test-'))
  mkdirSync(join(folder, 'now'))
  for (const one of records) writeFileSync(picturePath(folder, 'now', one), `picture ${one.id}`)
  writeState(folder, { version: 1, beforeBrowser, records })
  return folder
}

test('every ID is there once, and every special look names a screen', () => {
  const ids = SHOTS.map((shot) => shot.id)
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])
  expect(unknownLooks()).toEqual([])
})

test('the window grows for a panel that is cut, not for one with a limit of its own', async ({
  page,
}) => {
  await page.setViewportSize({ width: 600, height: 400 })
  await open(
    page,
    `<style>body { margin: 0; height: 100vh; display: flex; flex-direction: column }</style>
     <div style="flex: 1; overflow: auto"><div style="height: 900px"></div></div>
     <pre style="flex: none; margin: 0; max-height: 100px; overflow: auto">${'line\n'.repeat(300)}</pre>`,
  )
  expect(await growWindow(page, null)).toBe(false)
  expect(page.viewportSize()).toEqual({ width: 600, height: 1000 })
})

test('a page longer than the limit is cut, and says so', async ({ page }) => {
  await open(page, '<div style="height: 60000px"></div>')
  expect(await growWindow(page, null)).toBe(true)
})

test('a screen that never holds still fails', async ({ page }) => {
  await open(
    page,
    '<p></p><script>let n = 0; setInterval(() => (document.querySelector("p").textContent = n++), 20)</script>',
  )
  await expect(stillPicture(page)).rejects.toThrow('does not hold still')
})

test('a screen that scrolls sideways or writes to the console fails', async ({ page }) => {
  const messages = await open(
    page,
    '<div class="wide" style="width: 5000px; height: 9px"></div><script>console.error("broken")</script>',
  )
  await expect(checkPage(page, SHOT, messages)).rejects.toThrow(
    /Sideways: .*\n(.*\n)*error: broken/,
  )
  const known = { ...SHOT, console: /broken/ }
  await page.locator('.wide').evaluate((element) => Reflect.get(element, 'remove').call(element))
  await checkPage(page, known, messages)
})

const RESULTS = fileURLToPath(new URL('../.results/', import.meta.url))

/** A picture of a square, kept as the one of `id`. */
async function kept(page: Page, id: string): Promise<PictureRecord> {
  await page.setViewportSize({ width: 200, height: 200 })
  await page.setContent('<body style="margin: 0"><div style="height: 50px; background: #2060c0">')
  const one = record(id)
  const before = picturePath(RESULTS, 'before', one)
  mkdirSync(dirname(before), { recursive: true })
  writeFileSync(before, await page.screenshot())
  return one
}

async function restyle(page: Page, style: string): Promise<Buffer> {
  await page.locator('div').evaluate((div, css) => {
    Reflect.get(div, 'setAttribute').call(div, 'style', css)
  }, style)
  return page.screenshot()
}

test('a picture is new, the same or slightly different', async ({ page }, info) => {
  const one = await kept(page, 'compare-same')
  const compare = (picture: Buffer, name = one) => compareWithBefore(info, picture, name, RESULTS)
  const picture = await page.screenshot()
  expect(compare(picture, record('compare-new'))).toBe('new')
  expect(compare(picture)).toBe('same')
  expect(compare(await restyle(page, 'height: 50px; background: #2060c3'))).toBe('slight')
})

for (const [what, change] of [
  ['one row', 'height: 51px; background: #2060c0'],
  ['its size', null],
] as const) {
  test(`a picture that differs in ${what} is changed, and fails`, async ({ page }, info) => {
    const id = `compare-${what.replace(' ', '-')}`
    const one = await kept(page, id)
    if (change === null) await page.setViewportSize({ width: 200, height: 201 })
    const picture = change === null ? await page.screenshot() : await restyle(page, change)
    // The failed comparison is what this test expects: without it, `fail` reports the test.
    test.fail()
    compareWithBefore(info, picture, one, RESULTS)
  })
}

test('a run replaces its own records and drops what the catalogue no longer has', () => {
  const gone = record('gone')
  const folder = folderOf([record('a'), record('b'), gone])
  const names = new Set([record('a'), record('b')].map(pictureName))
  const taken = [record('a', { status: 'changed' })]
  const state = mergeRun(folder, readState(folder), taken, names)
  expect(state.records.map((one) => [one.id, one.status])).toEqual([
    ['a', 'changed'],
    ['b', 'new'],
  ])
  expect(readdirSync(join(folder, 'now'))).not.toContain(pictureName(gone))
})

test('keep takes the last pictures but not those of a failed screen', () => {
  const folder = folderOf([record('a'), record('b', { status: 'failed' })])
  expect(keep(folder, [])).toEqual({
    kept: 1,
    failed: [pictureName(record('b'))],
    problem: null,
  })
  expect(readdirSync(join(folder, 'before'))).toEqual([pictureName(record('a'))])
  const state = readState(folder)
  expect(state.beforeBrowser).toBe('one')
  expect(state.records.map((one) => one.status)).toEqual(['same', 'failed'])
  expect(keep(folder, ['nothing']).problem).toContain('nothing')
})

test('pictures of two browsers are not compared', () => {
  const folder = folderOf([record('a')])
  expect(otherBrowser(folder, 'two')).toBeNull()
  keep(folder, [])
  expect(otherBrowser(folder, 'one')).toBeNull()
  expect(otherBrowser(folder, 'two')).toContain('from one')
  writeState(folder, { ...readState(folder), records: [record('a', { browser: 'two' })] })
  expect(keep(folder, ['a']).problem).toContain('different browsers')
})

test('the gallery finds what changed, and shows an error as text', async ({ page }) => {
  const records = [
    record('plain', { status: 'same' }),
    record('moved', { status: 'changed' }),
    record('broken', { status: 'failed', error: '</script><b id="injected">no</b>' }),
  ]
  const folder = folderOf(records)
  const state: State = { version: 1, beforeBrowser: 'one', records }
  writeFileSync(join(folder, 'index.html'), await galleryPage(state))
  await page.goto(pathToFileURL(join(folder, 'index.html')).href)

  const titles = page.locator('main h2')
  await expect(titles).toHaveText(['moved', 'broken'])
  await expect(page.locator('main pre')).toHaveText('</script><b id="injected">no</b>')
  await expect(page.locator('#injected')).toHaveCount(0)
  await page.getByRole('button', { name: 'Slider' }).click()
  await expect(page.locator('main .shot img')).toHaveCount(2)

  await page.getByRole('checkbox', { name: 'Only what changed' }).uncheck()
  await expect(titles).toHaveCount(3)
  await page.getByRole('searchbox', { name: 'Filter' }).fill('plain')
  await expect(titles).toHaveText(['plain'])
  await page.reload()
  await expect(titles).toHaveText(['plain'])
  await page.locator('.shot').click()
  await expect(page.locator('dialog')).toContainText('1 of 1')
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toBeHidden()
})
