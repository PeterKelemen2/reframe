import { expect, type Page } from '@playwright/test'

import { screens as buildScreens } from '../a11y/screens/builds'
import { screens as phoneScreens } from '../a11y/screens/phone'
import { screens as pictureScreens } from '../a11y/screens/picture'
import { screens as shellScreens } from '../a11y/screens/shell'
import { screens as tracksScreens } from '../a11y/screens/tracks'
import type { Screen } from '../a11y/types'
import { TOKEN } from '../support/servers'
import { more } from './more'
import type { Project, Theme } from './types'

/** How a screen's picture differs from the usual one. */
export interface Look {
  /** No picture, and why. */
  skip?: string
  /** The heading it is under in the gallery. */
  group?: string
  /**
   * `whole`: the window grows until the page, or the dialog over it, hides nothing. `window`: the
   * window as it is. `region`: only the screen's region, in a grown window. Without it, a menu
   * over the page gives `window`, since a resize closes it, and everything else `whole`.
   */
  frame?: 'whole' | 'window' | 'region'
  /** The element to scroll to; `keep`: leave the panels as the setup left them. */
  scroll?: string
  /** The pointer stays where the setup left it. */
  pointer?: 'keep'
  /** The screen is one that loads: no wait for its requests. */
  busy?: boolean
  /** Both without it. */
  themes?: readonly Theme[]
  /** Only these sizes. */
  on?: readonly Project[]
  /** Also in the sizes that only take the main screens. */
  small?: boolean
}

export interface Shot extends Look {
  id: string
  group: string
  layout?: 'phone'
  region?: string
  console?: RegExp
  setup(page: Page): Promise<void>
  reopen?(page: Page): Promise<void>
}

const LOOK: Record<string, Look> = {
  queue: { skip: 'three messages cover it: queue-states' },
  'job-log': { skip: 'the log is empty: job-log-lines' },
  // The hovered message is the screen, and it is gone soon after the pointer.
  toast: { frame: 'window', pointer: 'keep' },
  // Their two servers are those of one browser.
  'builds-available-refusal': { on: ['desktop'] },
  'builds-remove-dialog': { on: ['desktop'] },
  'builds-unknown-question': { on: ['desktop'] },
  'builds-lost-encoders': { on: ['desktop'] },
  'builds-programs': { on: ['desktop'] },
  'builds-web-refusal': { on: ['desktop'] },
  'video-nvenc-builds': { group: 'FFmpeg builds' },
  // Twenty thousand pixels of languages.
  'language-picker': { frame: 'window' },
  settings: { small: true },
  summary: { small: true },
  dimensions: { small: true },
  filters: { small: true },
  video: { small: true },
  audio: { small: true },
  subtitles: { small: true },
  chapters: { small: true },
  tags: { small: true },
  presets: { small: true },
  group: { small: true },
  matrix: { small: true },
  defaults: { small: true },
  'workspace-empty': { small: true },
  'file-browser': { small: true },
}

const GROUPS: [RegExp, string][] = [
  [/^settings/, 'Settings'],
  [/^(queue|job)-?(?!group)/, 'Queue'],
  [/^builds/, 'FFmpeg builds'],
  [/^(help|filter-help)/, 'Help'],
  [/^preset/, 'Presets'],
  [/^(login|first-run)/, 'Before the app'],
]
const AREAS: Record<Screen['area'], string> = {
  shell: 'The app',
  picture: 'Picture',
  tracks: 'Tracks and groups',
}

export function shotOf(screen: Screen & Look): Shot {
  const { id, area, region } = screen
  const group = GROUPS.find(([pattern]) => pattern.test(id))?.[1] ?? AREAS[area]
  // One picture for each section: the whole page is `settings`.
  const frame = region?.startsWith('[data-section=') ? 'region' : undefined
  return { frame, ...screen, ...LOOK[id], group: screen.group ?? LOOK[id]?.group ?? group }
}

const GATE = [
  ...shellScreens,
  ...pictureScreens,
  ...tracksScreens,
  ...phoneScreens,
  ...buildScreens,
]
const SCREENS: readonly (Screen & Look)[] = [...GATE, ...more]

const DENSITIES = ['Comfortable', 'Compact'] as const
const WIDTHS = { wide: { width: 1280, height: 800 }, phone: { width: 412, height: 839 } }

/** Every base component in both colour schemes on one page, which only a dev server has. */
const SANDBOX: readonly Shot[] = Object.entries(WIDTHS).flatMap(([width, size]) =>
  DENSITIES.map((density) => ({
    id: `components-${width}-${density.toLowerCase()}`,
    group: 'Components',
    on: ['sandbox'],
    themes: ['light'],
    async setup(page) {
      await page.setViewportSize(size)
      await page.goto(`/sandbox#token=${TOKEN}`)
      const button = page.getByRole('button', { name: density, exact: true })
      await button.click()
      await expect(button).toHaveAttribute('aria-pressed', 'true')
    },
  })),
)

export const SHOTS: readonly Shot[] = [...SANDBOX, ...SCREENS.map(shotOf)].filter(
  (shot) => shot.skip === undefined,
)

/** The projects that photograph `shot`. */
export function projectsOf(shot: Shot): Project[] {
  if (shot.on !== undefined) return [...shot.on]
  if (shot.layout === 'phone') return ['phone']
  return shot.small ? ['desktop', 'phone', 'tablet', 'compact'] : ['desktop', 'phone']
}

/** IDs in `LOOK` that no screen has. */
export function unknownLooks(): string[] {
  const ids = new Set(GATE.map((screen) => screen.id))
  return Object.keys(LOOK).filter((id) => !ids.has(id))
}

export const THEMES: readonly Theme[] = ['light', 'dark']
