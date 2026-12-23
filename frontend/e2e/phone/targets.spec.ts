import type { APIRequestContext, Page } from '@playwright/test'

import {
  addJobs,
  changeSettings,
  expand,
  openApp,
  openCommand,
  openFile,
  openNaming,
  readQueue,
  waitForStore,
} from '../support/app'
import { openFirstRun, withoutFfmpeg } from '../support/ffmpeg'
import { showPart } from '../support/phone'
import { expect, test } from '../support/test'
import { choosePreset, goTo, openAdvanced, openSeason, openTab, showTab } from '../a11y/steps'

// A phone, and a tablet on its side: touch with the desktop's layout.
const PHONE = { width: 360, height: 740 }
const TABLET = { width: 1180, height: 820 }

interface Findings {
  targets: string[]
  fields: string[]
}

/**
 * The controls in `region` that a finger cannot hit on a 44×44 px square around their middle,
 * and the fields whose text is so small that iOS Safari zooms the page when they get the focus.
 */
function measure(page: Page, region: string): Promise<Findings> {
  return page.evaluate(async (selector) => {
    // This file is type-checked without the DOM library.
    interface Box {
      tagName: string
      type?: string
      className: unknown
      textContent: string | null
      labels?: Iterable<Box> | null
      parentElement: Box | null
      firstElementChild: Box | null
      childNodes: Iterable<{ nodeType: number; textContent: string | null }>
      contains(other: Box): boolean
      closest(selector: string): Box | null
      matches(selector: string): boolean
      querySelector(selector: string): Box | null
      querySelectorAll(selector: string): Iterable<Box>
      getAttribute(name: string): string | null
      checkVisibility(options: object): boolean
      scrollIntoView(options: object): void
      getBoundingClientRect(): {
        left: number
        right: number
        top: number
        bottom: number
        width: number
        height: number
      }
    }
    const doc = Reflect.get(globalThis, 'document') as {
      querySelectorAll(selector: string): Iterable<Box>
      elementFromPoint(x: number, y: number): Box | null
    }
    const styleOf = Reflect.get(globalThis, 'getComputedStyle') as (box: Box) => {
      fontSize: string
      borderTopLeftRadius: string
      borderTopRightRadius: string
      borderBottomLeftRadius: string
      borderBottomRightRadius: string
    }
    // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page
    const nextFrame = () =>
      new Promise((resolve) => {
        const request = Reflect.get(globalThis, 'requestAnimationFrame') as (
          run: () => void,
        ) => void
        request(() => request(() => resolve(undefined)))
      })

    const CONTROLS = [
      'a[href]',
      'button',
      'input',
      'select',
      'summary',
      'textarea',
      // A finger drags these, not the small handles that the keyboard moves.
      '.crop-overlay__target',
      // A column's heading that sorts.
      'th[aria-sort]',
      ...[
        'button',
        'checkbox',
        'combobox',
        'link',
        'menuitem',
        'menuitemcheckbox',
        'menuitemradio',
        'option',
        'radio',
        'slider',
        'switch',
        'tab',
        'treeitem',
      ].map((role) => `[role="${role}"]`),
    ].join(', ')

    /** The box that a finger aims at for `control`. */
    function boxOf(control: Box): Box {
      // The whole select opens it, not only the text in it.
      const select = control.closest('.p-select, .p-multiselect')
      if (select !== null && control.closest('.p-select-overlay') === null) return select
      const item = control.closest('[role="menuitem"]')
      if (item !== null) return item.querySelector('[data-pc-section="itemcontent"]') ?? item
      // A folder's box holds the rows below it.
      if (control.getAttribute('role') === 'treeitem') {
        if (control.querySelector('[role="treeitem"]') !== null) return control.firstElementChild!
      }
      return control
    }

    /**
     * Smaller on purpose: a link in a sentence (WCAG 2.5.5); the dots of the programme strip's
     * frames, which are one slider; the split's range and the crop's handles, which a finger
     * does not use (it has the picture's grip and targets).
     */
    function excepted(control: Box): boolean {
      const unused = [
        '.programme-strip__dot',
        '.split-compare input[type="range"]',
        '.crop-overlay__handle',
      ]
      if (control.matches(unused.join(', '))) return true
      if (!control.matches('a[href]')) return false
      return [...control.parentElement!.childNodes].some(
        (node) => node.nodeType === 3 && node.textContent!.trim() !== '',
      )
    }

    function shown(box: Box): boolean {
      const rect = box.getBoundingClientRect()
      if (rect.width <= 1 || rect.height <= 1) return false
      if (!box.checkVisibility({ checkVisibilityCSS: true })) return false
      return (
        box.closest(
          '[inert], .rf-sr-only, [data-p-hidden-accessible], [data-p-hidden-focusable]',
        ) === null
      )
    }

    function describe(box: Box): string {
      const classes = String(box.className).trim().split(/\s+/).slice(0, 3).join('.')
      const name = (
        box.getAttribute('aria-label') ??
        box.textContent?.trim().replace(/\s+/g, ' ') ??
        ''
      ).slice(0, 40)
      const action = box.getAttribute('data-action') ?? box.getAttribute('data-field') ?? ''
      const parent = String(box.parentElement?.className ?? '')
        .trim()
        .split(/\s+/)[0]
      return `${parent}>${box.tagName.toLowerCase()}.${classes}[${action}] "${name}"`
    }

    function owns(box: Box, hit: Box): boolean {
      if (box.contains(hit)) return true
      const label = box.closest('label')
      if (label !== null && label.contains(hit)) return true
      return [...(box.labels ?? [])].some((found) => found.contains(hit))
    }

    const targets: string[] = []
    const fields: string[] = []
    const done = new Set<Box>()
    for (const root of doc.querySelectorAll(selector)) {
      for (const control of [root, ...root.querySelectorAll('*')]) {
        if (
          control.matches('input, textarea, select') &&
          !/^(checkbox|radio|range|file|hidden|color)$/.test(control.type ?? '') &&
          shown(control) &&
          parseFloat(styleOf(control).fontSize) < 16
        ) {
          fields.push(`${describe(control)}: ${styleOf(control).fontSize}`)
        }
        if (!control.matches(CONTROLS)) continue
        const off = ':disabled, .p-disabled'
        if (control.matches(off) || control.closest('[aria-disabled="true"]') !== null) continue
        // PrimeVue calls a list's group heading an option.
        if (control.matches('.p-listbox-option-group, .p-select-option-group')) continue
        const box = boxOf(control)
        if (done.has(box) || !shown(box) || excepted(control)) continue
        done.add(box)

        // Where a tap near the edge of the 44 px square lands on something else.
        const miss = (): string | null => {
          const rect = box.getBoundingClientRect()
          const x = rect.left + rect.width / 2
          const y = rect.top + rect.height / 2
          // 20 px from the middle: a joined button lies 1 px over its neighbour. A rounded
          // corner is not part of the box, so the point there is nearer to the middle.
          const style = styleOf(box)
          // oxlint-disable-next-line unicorn/consistent-function-scoping -- it runs in the page
          const corner = (dx: number, dy: number, radius: string): number[] => {
            const round = Math.min(parseFloat(radius) || 0, 22)
            const reach = Math.min(20, Math.floor(21 - 0.3 * round))
            return [dx * reach, dy * reach]
          }
          const points = [
            [0, 0],
            [-20, 0],
            [20, 0],
            [0, -20],
            [0, 20],
            corner(-1, -1, style.borderTopLeftRadius),
            corner(1, -1, style.borderTopRightRadius),
            corner(-1, 1, style.borderBottomLeftRadius),
            corner(1, 1, style.borderBottomRightRadius),
          ]
          for (const [dx, dy] of points) {
            const hit = doc.elementFromPoint(x + dx!, y + dy!)
            if (hit !== null && owns(box, hit)) continue
            return (
              `${describe(box)} ${Math.round(rect.width)}×${Math.round(rect.height)} ` +
              `at ${Math.round(x)},${Math.round(y)} (${dx},${dy}) hits ` +
              `${hit === null ? 'nothing' : describe(hit)}`
            )
          }
          return null
        }
        if (miss() === null) continue
        // It may only be at the edge of its scroller, or under what lies over that edge.
        box.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
        // oxlint-disable-next-line eslint/no-await-in-loop -- one control after the other
        await nextFrame()
        const found = miss()
        if (found !== null) targets.push(found)
      }
    }
    return { targets, fields }
  }, region)
}

/** Changes the density in the server's settings, and has the open page read them again. */
async function setDensity(page: Page, request: APIRequestContext, density: string): Promise<void> {
  await changeSettings(request, [{ op: 'replace', path: '/appearance/density', value: density }])
  await page.evaluate(async (value) => {
    // This file is type-checked without the DOM library.
    const doc = Reflect.get(globalThis, 'document') as {
      querySelector(selector: string): object
      documentElement: { setAttribute(name: string, value: string): void }
    }
    let store: unknown = doc.querySelector('#app')
    for (const key of ['__vue_app__', 'config', 'globalProperties', '$pinia', '_s']) {
      store = Reflect.get(store as object, key)
    }
    try {
      await (store as Map<string, { load(): Promise<void> }>).get('settings')!.load()
    } catch {
      // Not signed in yet: the page keeps the browser's own choice, so set what it would set.
      doc.documentElement.setAttribute('data-density', value)
    }
  }, density)
  await expect(page.locator(`html[data-density="${density}"]`)).toHaveCount(1)
}

/** Measures `region` as it is, in both densities, and leaves the comfortable one. */
async function check(page: Page, where: string, region = '#app'): Promise<void> {
  // A toast would lie on the controls under it.
  if (region !== '.p-toast') {
    await page.locator('.p-toast-close-button').evaluateAll((buttons) => {
      for (const button of buttons) Reflect.get(button, 'click').call(button)
    })
    await expect(page.locator('.p-toast-message')).toHaveCount(0)
  }
  for (const density of ['compact', 'comfortable']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one density after the other
    await setDensity(page, page.request, density)
    // oxlint-disable-next-line eslint/no-await-in-loop -- one density after the other
    const found = await measure(page, region)
    const at = `${where}, ${page.viewportSize()!.width} px, ${density}`
    expect.soft(found.targets, `${at}: smaller than 44×44 px`).toEqual([])
    expect.soft(found.fields, `${at}: iOS zooms on focus`).toEqual([])
  }
}

async function resize(page: Page, size: typeof PHONE, layout: string): Promise<void> {
  await page.setViewportSize(size)
  await expect(page.locator(`html[data-layout="${layout}"]`)).toHaveCount(1)
}

/** The view in the phone's layout and, on a tablet, in the desktop's. */
async function checkBoth(page: Page, where: string, region?: string): Promise<void> {
  await check(page, where, region)
  await resize(page, TABLET, 'desktop')
  await check(page, where, region)
  await resize(page, PHONE, 'phone')
}

async function escape(page: Page, overlay: string): Promise<void> {
  await page.keyboard.press('Escape')
  await expect(page.locator(overlay)).toHaveCount(0)
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(PHONE)
  // Nothing is measured while it slides or grows into its place.
  await page.emulateMedia({ reducedMotion: 'reduce' })
})

test.afterEach(async ({ request }) => {
  await changeSettings(request, [
    { op: 'replace', path: '/appearance/density', value: 'comfortable' },
  ])
})

test('the tabs and the header of a file take a finger', async ({ page }) => {
  await openTab(page, 'multitrack.mkv', 'Summary')
  const output = page.locator('[data-card="output"]')
  await openNaming(output)
  await expand(output.getByRole('button', { name: 'Variables', exact: true }))
  await expand(output.getByRole('button', { name: 'Parsed name' }))
  await checkBoth(page, 'Summary')

  await showTab(page, 'Filters')
  for (const filter of ['denoise', 'colorspace']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one filter after the other
    await page.locator(`[data-filter="${filter}"]`).getByRole('switch').click()
  }
  await checkBoth(page, 'Filters')

  await showTab(page, 'Video')
  await openAdvanced(page)
  await openCommand(page)
  await checkBoth(page, 'Video')

  await showTab(page, 'Audio')
  await page.locator('[data-select="all"]').click()
  const metadata = '[data-metadata="audio[1].metadata"]'
  await expand(page.locator(`${metadata} [data-action="metadata-toggle"]`))
  await checkBoth(page, 'Audio')

  await showTab(page, 'Subtitles')
  await page.locator('[data-action="add-external"]').click()
  const browser = page.locator('.file-browser-dialog')
  await browser.locator('.file-browser__entry[data-name="text-subs.en.srt"]').click()
  await browser.locator('[data-action="confirm"]').click()
  await expect(browser).toBeHidden()
  await checkBoth(page, 'Subtitles')

  await showTab(page, 'Tags')
  await checkBoth(page, 'Tags')

  await showPart(page, 'preview')
  await expect(page.locator('.preview-panel img[data-field="frame"]')).toBeVisible()
  await checkBoth(page, 'the preview')
  await page
    .locator('.preview-panel [data-field="view-mode"]')
    .getByRole('button', { name: 'Split', exact: true })
    .click()
  await expect(page.locator('.preview-panel .split-compare')).toBeVisible()
  await check(page, 'the split', '.preview-panel')
  await page.locator('[data-action="encode-clip"]').click()
  await expect(page.locator('[data-field="clip-result"]')).toBeVisible({ timeout: 60_000 })
  await checkBoth(page, 'the clip', '.preview-panel')

  await showPart(page, 'sources')
  await checkBoth(page, 'the sources')
})

test('the dialogs and popovers of a file take a finger', async ({ page }) => {
  await openApp(page)
  await check(page, 'the empty workspace')
  await page.keyboard.press('ControlOrMeta+O')
  await page.locator('.file-browser__entry[data-name="multitrack.mkv"]').click()
  await checkBoth(page, 'the file browser', '.file-browser-dialog')
  await escape(page, '.file-browser-dialog')
  await openFile(page, 'letterbox.mkv', 'media')
  await showTab(page, 'Dimensions')
  await expand(page.getByRole('button', { name: 'Advanced', exact: true }))
  await page
    .locator('[data-control="crop-mode"]')
    .getByRole('button', { name: 'Manual', exact: true })
    .click()
  await checkBoth(page, 'Dimensions')
  await showPart(page, 'preview')
  await expect(page.locator('.crop-overlay')).toBeVisible()
  await check(page, 'the crop handles', '.preview-panel')
  await showTab(page, 'Dimensions')
  await page.getByRole('button', { name: 'Check crop' }).click()
  await expect(page.locator('.crop-check [data-frame]').first()).toBeVisible()
  await check(page, 'the crop check', '.crop-check')
  await escape(page, '.crop-check')

  await openFile(page, 'chapters.mkv', 'output')
  await page.locator('.workspace__header [data-field="range"]').click()
  const range = page.locator('.range-popover')
  for (const mode of ['chapters', 'time', 'frames']) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one mode after the other
    await range.locator(`[data-range-mode="${mode}"]`).click()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one mode after the other
    await check(page, `the range by ${mode}`, '.range-popover')
  }
  await escape(page, '.range-popover')
  await showTab(page, 'Chapters')
  await checkBoth(page, 'Chapters')

  await openFile(page, 'multitrack.mkv', 'media')
  await page.locator('.preset-picker__trigger').click()
  await expect(page.locator('.preset-picker__list')).toBeVisible()
  await check(page, 'the preset list', '.preset-picker__popover')
  await escape(page, '.preset-picker__popover')
  await page.locator('.preset-picker__actions').click()
  await check(page, 'the preset’s menu', '.preset-picker__menu')
  await page.getByRole('menuitem', { name: 'Save as new preset…' }).click()
  await check(page, 'Save as new preset', '.preset-name-dialog')
  await escape(page, '.preset-name-dialog')

  await showTab(page, 'Audio')
  await page.locator('[data-select="all"]').click()
  await page.locator('[data-action="bulk-edit"]').click()
  await page.locator('.bulk-edit').getByRole('checkbox', { name: 'Set the language' }).click()
  await check(page, 'the bulk edit', '.bulk-edit')
  await page.locator('.bulk-edit .language-picker__trigger').click()
  await check(page, 'the language picker', '.language-picker-dialog')
  await escape(page, '.language-picker-dialog')
  await escape(page, '.bulk-edit')
  const defaults = page.getByRole('menuitem', { name: 'Defaults…' })
  // The scroll that brings the button into view lands after the tap and closes the menu.
  await expect(async () => {
    await page.locator('[data-list="audio"] [data-action="more"]').click()
    await expect(defaults).toBeVisible({ timeout: 500 })
  }).toPass()
  await check(page, 'the list’s menu', '.p-menu-overlay')
  await defaults.click()
  const dialog = page.locator('.defaults-dialog')
  await expect(dialog.locator('.defaults-preview__table').first()).toBeVisible()
  await dialog.locator('[data-action="expand"]').first().click()
  await checkBoth(page, 'the defaults', '.defaults-dialog')
  await escape(page, '.defaults-dialog')

  await choosePreset(page, 'h265-nvenc-1080p')
  await page.locator('.validation-summary').click()
  await expect(page.locator('.validation-summary__list .rf-issue').first()).toBeVisible()
  await check(page, 'the issues', '.p-popover')
})

test('a season takes a finger', async ({ page }) => {
  await openSeason(page)
  await showPart(page, 'sources')
  await checkBoth(page, 'the season’s sources')
  await page.locator('.sources-panel__group-menu').first().click()
  await check(page, 'the group’s menu', '.p-contextmenu, .p-menu-overlay')
  await page.keyboard.press('Escape')

  await showTab(page, 'Audio')
  // For one file its tracks are the group's to add and move: a tap on a greyed-out button says so.
  const scope = page.locator('.group-banner [data-field="scope"]')
  await scope.getByRole('button', { name: /^This file only/ }).tap()
  for (const action of ['[data-move="down"]', '[data-action="add"]']) {
    const button = page.locator(`[data-list="audio"] ${action}`).first()
    // A forced tap does not wait for the buttons to move down, below the note that comes with it.
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tooltip after the other
    await expect(button).toBeDisabled()
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tooltip after the other
    await button.tap({ force: true })
    // oxlint-disable-next-line eslint/no-await-in-loop -- one tooltip after the other
    await expect(page.locator('.p-tooltip-text')).toContainText('group')
  }
  await scope.getByRole('button', { name: /^Group/ }).tap()
  const row = page.locator('[data-list="audio"] [data-path="audio[1]"]')
  await expand(row.getByRole('combobox', { name: 'Encoder', exact: true }))
  await page.getByRole('option', { name: 'AC-3', exact: true }).click()
  await checkBoth(page, 'the group’s audio')
  await page.locator('.group-banner [data-action="group-help"]').click()
  await check(page, 'the group’s help', '.p-popover')
  await page.keyboard.press('Escape')

  await page.locator('.group-banner [data-action="check-group"]').click()
  await expect(page.locator('.matrix-dialog .matrix__label').first()).toHaveText('E01')
  await waitForStore(page, 'editor', 'resolving', false)
  await checkBoth(page, 'the matrix', '.matrix-dialog')
  await page.locator('.matrix-dialog .matrix__cell').first().click()
  await check(page, 'the track picker', '.matrix-popover')
  await page.keyboard.press('Escape')
  await escape(page, '.matrix-dialog')

  await page.locator('.status-bar__add').click()
  await expect(page.locator('.queue-group-dialog')).toBeVisible({ timeout: 120_000 })
  await check(page, 'Queue the group', '.queue-group-dialog')
  await escape(page, '.queue-group-dialog')

  await page.locator('.group-banner [data-action="group-more"]').click()
  await check(page, 'the banner’s menu', '.p-menu-overlay')
  await page.getByRole('menuitem', { name: 'Close group' }).click()
  await page.locator('.scope-change [data-choice="group"]').click()
  await expect(page.locator('.p-dialog-mask')).toHaveCount(0)
  await checkBoth(page, 'one episode of the group')
  await page.locator('.group-banner [data-action="apply-to-group"]').click()
  await check(page, 'Apply to group', '.apply-to-group')
  await escape(page, '.apply-to-group')
  await showTab(page, 'Video')
  await page.getByRole('switch', { name: 'Fast decode' }).click()
  await page.locator('.status-bar__add').click()
  await check(page, 'the changes to one file', '[role="alertdialog"]')
})

test('the queue and the other views take a finger', async ({ page }) => {
  await openApp(page)
  await openFile(page, 'multitrack.mkv')
  await choosePreset(page, 'h264-mkv-1080p')
  await page.locator('.status-bar__add').click()
  await expect(page.locator('.p-toast-message')).not.toHaveCount(0)
  await check(page, 'the toast', '.p-toast')
  const waiting = (await readQueue(page.request)).jobs.find((job) => job.state === 'waiting')!
  await addJobs(page.request, [waiting.settings])
  await goTo(page, 'Queue')
  await page.locator('.queue-controls [data-action="start"]').click()
  await expect(page.locator('[data-job][data-state="done"]')).toHaveCount(1, { timeout: 60_000 })
  await checkBoth(page, 'the queue')
  await page.locator('[data-job] [data-action="more"]').first().click()
  await check(page, 'the job’s menu', '.job-menu__list')
  await page.keyboard.press('Escape')
  await page.locator('[data-job][data-state="failed"] [data-action="log"]').click()
  await expect(page.locator('[data-component="job-log"]')).toBeVisible()
  await check(page, 'the job log', '[data-component="job-log"]')
  await escape(page, '[data-component="job-log"]')

  await goTo(page, 'Activity')
  await expect(page.locator('.nav-sheet')).toHaveCount(0)
  await checkBoth(page, 'Activity')
  await goTo(page, 'Presets')
  await expect(page.locator('.nav-sheet')).toHaveCount(0)
  await page.locator('[role="treeitem"][data-preset="h264-mkv-1080p"]').click()
  await checkBoth(page, 'Presets')
  await goTo(page, 'Settings')
  await expect(page.locator('.nav-sheet')).toHaveCount(0)
  await expect(page.locator('[data-section-link="tools"]')).toBeVisible()
  await checkBoth(page, 'Settings')

  await page.locator('.nav-bar [data-action="more"]').click()
  await check(page, 'the More sheet', '.nav-sheet')
  await page.locator('.nav-sheet [data-action="help"]').click()
  const help = page.locator('.help-panel')
  await expect(help.locator('.help-panel__article')).toBeVisible()
  await checkBoth(page, 'Help', '.help-panel')
  await help.getByRole('searchbox').fill('internet')
  await expect(help.locator('.help-panel__result').first()).toBeVisible()
  await check(page, 'the Help search', '.help-panel')
  await help.locator('[data-action="pages"]').click()
  await check(page, 'the Help pages', '.help-panel')
})

test('what a pointer reads by resting on it, a finger reads too', async ({ page }) => {
  await openApp(page)
  await goTo(page, 'Presets')
  await page.locator('[role="treeitem"][data-preset="h264-mkv-1080p"]').tap()
  // Only a preset of your own has Update, greyed out while no job is open.
  await page.locator('.preset-details__duplicate').tap()
  await expect(page.locator('.preset-details__update-note')).toBeVisible()
  await goTo(page, 'Workspace')

  await openFile(page, 'multitrack.mkv')
  await showPart(page, 'sources')
  await page.locator('[data-action="source-menu"]').first().tap()
  await expect(page.locator('.sources-menu__path')).toContainText('/multitrack.mkv')
  await page.keyboard.press('Escape')

  // The scan and subtitle file buttons run on a tap: their tooltips are text too.
  await showPart(page, 'edit')
  await showTab(page, 'Audio')
  await expand(page.locator('[data-panel="audio"]').getByRole('button', { name: /^Source tracks/ }))
  await expect(page.locator('[data-panel="audio"] .track-table__help')).toContainText('bitrate')
  await showTab(page, 'Subtitles')
  const external = page.locator('[data-list="subtitles"] .output-tracks__external-help')
  await expect(external).toContainText(['PGS', 'from this device'])
  await expect(external.first()).toBeVisible()
  await expect(external.last()).toBeVisible()

  await resize(page, TABLET, 'desktop')
  const path = page.locator('.status-bar [data-field="output-path"]')
  await path.tap()
  await expect(page.locator('.p-tooltip-text')).toHaveText((await path.textContent())!.trim())
  await resize(page, PHONE, 'phone')

  await page.locator('.status-bar__add').click()
  await goTo(page, 'Queue')
  // The card shows the output's name; the folder it goes to is in the tooltip.
  await page.locator('[data-job] [data-field="output"]').first().tap()
  await expect(page.locator('.p-tooltip-text')).toContainText('/multitrack')
  await page.locator('.queue-controls__help').tap()
  await expect(page.locator('.rf-help__content')).toContainText('Stop')
})

test('the screens before the app take a finger', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.login-screen')).toBeVisible()
  await checkBoth(page, 'the sign-in')
  await withoutFfmpeg(page)
  // From here the token in the address fragment alone would not load the page anew.
  await page.goto('about:blank')
  await openFirstRun(page)
  await checkBoth(page, 'the first run')
})
