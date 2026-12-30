import type { Locator, Page } from '@playwright/test'

import { expand, openApp, openNaming } from '../support/app'
import { isPhone } from '../support/phone'
import { showStates } from '../support/queueStates'
import { expect } from '../support/test'
import { choosePreset, goTo, openAdvanced, openSeason, openTab, showTab } from '../a11y/steps'
import type { Schemas } from '../../src/api/types'
import { screens as tracksScreens } from '../a11y/screens/tracks'
import type { Screen } from '../a11y/types'
import { quiet } from './capture'
import type { Look } from './catalogue'

// States that the accessibility gate does not open. `region` is not used by a walk here.

const UNAVAILABLE_PRESET = 'h265-nvenc-1080p'

async function press(page: Page, target: Locator): Promise<void> {
  await ((await isPhone(page)) ? target.tap() : target.click())
}

/** Opens a screen of the gate, to go on from there. */
async function openScreen(page: Page, id: string): Promise<void> {
  const screen = tracksScreens.find((one) => one.id === id)
  if (screen === undefined) throw new Error(`The gate has no screen ${id}`)
  await screen.setup(page)
}

/** A popover of the group's table, opened by the first `button` in it. */
async function openInMatrix(page: Page, button: string, shown: string): Promise<void> {
  await openScreen(page, 'matrix')
  // A late answer draws the cells anew, and a popover whose cell is gone lies in the corner.
  await quiet(page)
  await press(page, page.locator(`.matrix-dialog ${button}`).first())
  await expect(page.locator(`.matrix-popover ${shown}`)).toBeVisible()
}

async function openCategory(page: Page, file: string, name: string | RegExp): Promise<void> {
  await openTab(page, file, 'Video')
  await openAdvanced(page)
  await press(page, page.locator('.advanced-options__category').filter({ hasText: name }))
}

/** The log of an x265 encode, as long as a window or two. */
function logText(): string {
  const progress = Array.from({ length: 30 }, (_, index) => {
    const frame = (index + 1) * 48
    const time = `00:00:${String((index + 1) * 2).padStart(2, '0')}.00`
    return `frame=${frame} fps=124 q=22.0 size=${frame * 9}KiB time=${time} bitrate=1482.1kbits/s speed=5.18x`
  })
  return [
    "Input #0, matroska,webm, from '/media/multitrack.mkv':",
    '  Duration: 00:01:00.00, start: 0.000000, bitrate: 5120 kb/s',
    '  Stream #0:0: Video: h264 (High), yuv420p(tv, bt709), 1920x1080, 23.98 fps',
    '  Stream #0:1(jpn): Audio: ac3, 48000 Hz, 5.1(side), fltp, 448 kb/s (default)',
    'x265 [info]: HEVC encoder version 4.1',
    'x265 [info]: Main 10 profile, Level-4 (Main tier)',
    ...progress,
    '[out#0/matroska] video:12960KiB audio:940KiB subtitle:2KiB',
    'Error while writing the trailer: No space left on device',
    '',
  ].join('\n')
}

export const more: (Screen & Look)[] = [
  {
    id: 'queue-states',
    area: 'shell',
    on: ['desktop', 'tablet', 'compact'],
    setup: showStates,
  },
  {
    id: 'queue-empty',
    area: 'shell',
    async setup(page) {
      await openApp(page)
      await goTo(page, 'Queue')
      await expect(page.locator('main[data-view="queue"]')).toBeVisible()
      await expect(page.locator('[data-job]')).toHaveCount(0)
    },
  },
  {
    id: 'job-log-lines',
    area: 'shell',
    async setup(page) {
      const text = logText()
      const chunk: Schemas['JobLogChunk'] = { text, next: text.length, more: false }
      await page.route('**/api/queue/*/log*', (route) => route.fulfill({ json: chunk }))
      await showStates(page)
      await press(page, page.locator('[data-job="failed"] [data-action="log"]'))
      await expect(page.locator('[data-component="job-log"]')).toContainText('No space left')
    },
  },
  {
    id: 'queue-cancel-question',
    area: 'shell',
    on: ['desktop'],
    async setup(page) {
      await showStates(page)
      await page.locator('[data-job="running"] [data-action="cancel"]').click()
      await expect(page.locator('.p-confirmdialog')).toBeVisible()
    },
  },
  {
    // The countdown before the computer is turned off.
    id: 'power-banner',
    area: 'shell',
    group: 'Queue',
    async setup(page) {
      const pending: Schemas['PowerState']['pending'] = {
        type: 'power.countdown',
        countdown_id: 'picture',
        action: 'shutdown',
        phase: 'tick',
        seconds_left: 42,
      }
      await page.route('**/api/power', (route) => route.fulfill({ json: { pending } }))
      await openApp(page)
      await expect(page.locator('[data-component="power-banner"]')).toBeVisible()
    },
  },
  {
    id: 'appearance-popover',
    area: 'shell',
    on: ['desktop'],
    async setup(page) {
      await openApp(page)
      await page.locator('.theme-switch__button').click()
      await expect(page.locator('.theme-switch')).toBeVisible()
    },
  },
  {
    id: 'preset-import',
    area: 'shell',
    async setup(page) {
      await openApp(page)
      await goTo(page, 'Presets')
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        press(page, page.locator('.preset-import__button')),
      ])
      await chooser.setFiles({
        name: 'presets-of-another-program.json',
        mimeType: 'application/json',
        buffer: Buffer.from('{}'),
      })
      await expect(page.locator('.preset-import')).toBeVisible()
    },
  },
  {
    // An edit of the whole group, then *This file only*: where does the edit go?
    id: 'scope-change',
    area: 'tracks',
    async setup(page) {
      await openSeason(page)
      await showTab(page, 'Video')
      await press(
        page,
        page
          .locator('[data-path="video.rate_control"]')
          .getByRole('button', { name: 'Average bitrate' }),
      )
      await expect(page.locator('.preset-picker__modified')).toBeVisible()
      const scope = page.locator('.group-banner [data-field="scope"]')
      await press(page, scope.getByRole('button', { name: /^This file only/ }))
      await expect(page.locator('.scope-change')).toBeVisible()
    },
  },
  {
    id: 'crop-check',
    area: 'picture',
    async setup(page) {
      await openTab(page, 'letterbox.mkv', 'Dimensions')
      await expect(page.locator('[data-line="detection"]')).toContainText('Detected')
      await press(page, page.getByRole('button', { name: 'Check crop' }))
      await expect(page.locator('.crop-check [data-frame] img').last()).toBeVisible()
    },
  },
  {
    id: 'video-unavailable',
    area: 'picture',
    // The server has no command for a job with errors, and says so with this status.
    console: /status of 422/,
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Video')
      await choosePreset(page, UNAVAILABLE_PRESET)
      await expect(page.locator('.validation-summary__part--error')).toBeVisible()
    },
  },
  {
    // HDR10 as the source: its colours, and the tone mapping that is offered.
    id: 'filters-hdr',
    area: 'picture',
    async setup(page) {
      await openTab(page, 'hdr10.mkv', 'Filters')
      await expect(page.locator('[data-panel="filters"]')).toContainText('HDR10')
    },
  },
  {
    id: 'chapters-group',
    area: 'tracks',
    async setup(page) {
      await openSeason(page)
      await showTab(page, 'Chapters')
    },
  },
  {
    id: 'source-tracks',
    area: 'tracks',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Audio')
      await expand(page.getByRole('button', { name: /^Source tracks/ }))
      await expand(page.locator('.track-table [aria-expanded]').first())
    },
  },
  {
    id: 'preset-changes',
    area: 'shell',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Video')
      await press(page, page.getByRole('switch', { name: 'Fast decode' }))
      await press(page, page.locator('.preset-picker__modified'))
      await expect(page.locator('.preset-changes__item').first()).toBeVisible()
    },
  },
  {
    id: 'matrix-track',
    area: 'tracks',
    setup: (page) => openInMatrix(page, '.matrix__cell', '.candidate-picker__option >> nth=0'),
  },
  {
    id: 'matrix-name',
    area: 'tracks',
    setup: (page) => openInMatrix(page, '.matrix__edit', '.name-fields'),
  },
  {
    id: 'video-advanced-custom',
    area: 'picture',
    setup: (page) => openCategory(page, 'multitrack.mkv', 'Custom parameters'),
  },
  {
    id: 'video-advanced-hdr',
    area: 'picture',
    async setup(page) {
      await openCategory(page, 'hdr10.mkv', 'HDR / colour')
      await expect(page.locator('.copy-hdr-metadata')).toBeVisible()
    },
  },
  {
    // The rarer fields of a codec rule.
    id: 'defaults-rule',
    area: 'tracks',
    scroll: '.rule-extras',
    async setup(page) {
      await openScreen(page, 'defaults')
      await press(page, page.locator('.defaults-dialog [data-action="expand"]').first())
      await expect(page.locator('.rule-extras').first()).toBeVisible()
    },
  },
  {
    // The defaults of a built-in preset, which only shows them.
    id: 'defaults-shown',
    area: 'tracks',
    async setup(page) {
      await openApp(page)
      await goTo(page, 'Presets')
      await press(page, page.getByRole('button', { name: 'Subtitle defaults…' }))
      await expect(page.locator('.defaults-dialog .shown-value').first()).toBeVisible()
    },
  },
  {
    // A variable that does not exist, with its fixes.
    id: 'naming-mistake',
    area: 'tracks',
    async setup(page) {
      await openTab(page, 'multitrack.mkv', 'Summary')
      const output = page.locator('[data-card="output"]')
      await openNaming(output)
      await output.locator('.naming-template input').first().fill('{main_titel}')
      await expect(output.locator('.naming-fixes')).toBeVisible()
    },
  },
  {
    // The first seconds, before the server answers.
    id: 'boot',
    area: 'shell',
    group: 'Before the app',
    busy: true,
    async setup(page) {
      await page.route('**/api/auth/status', () => undefined)
      await page.goto('/')
      await expect(page.locator('[data-phase="booting"]')).toBeVisible()
    },
  },
]
