import { defineConfig, devices } from '@playwright/test'

import { projectServers, webServers } from './e2e/support/servers'
import { specFiles } from './e2e/support/shard'

// Headless only, in every project: a headed browser or the UI mode would open windows on the
// owner's displays (docs/m4-breakdown.md, "Displays, windows and the pointer"). The list
// reporter prints to the terminal; the HTML reporter is left out because it opens a browser
// when a test fails.
const headless = true

/** The projects, in the order of their servers' ports. */
const PROJECTS = ['chromium', 'firefox', 'webkit', 'phone', 'phone-webkit'] as const
type Project = (typeof PROJECTS)[number]

/**
 * `E2E_PROJECTS=phone,phone-webkit`: only these projects. `--project` picks tests only: each
 * project of this list still starts its server.
 */
function chosenProjects(value: string | undefined = process.env.E2E_PROJECTS): Project[] {
  const names = (value ?? '').split(',').filter((name) => name !== '')
  const unknown = names.filter((name) => !(PROJECTS as readonly string[]).includes(name))
  if (unknown.length > 0) throw new Error(`E2E_PROJECTS has no project ${unknown.join(', ')}`)
  return PROJECTS.filter((project) => names.length === 0 || names.includes(project))
}

const isPhoneSpec = (path: string): boolean => path.startsWith('phone/')
const inPhoneSet = (path: string): boolean =>
  isPhoneSpec(path) || path.startsWith('flow3-') || path === 'a11y/gate.spec.ts'
// WebKit takes several times as long as Chromium, so it runs the main flow and the touch tests.
// E2E_PHONE_FULL=1 gives it the whole phone set.
const inPhoneWebkitSet = process.env.E2E_PHONE_FULL
  ? inPhoneSet
  : (path: string): boolean => path.startsWith('flow3-') || path.startsWith('phone/touch')

function testMatch(wanted: (path: string) => boolean): string[] {
  return specFiles('./e2e', wanted).map((path) => `**/e2e/${path}`)
}

const chosen = chosenProjects()
const allServers = projectServers(PROJECTS)
const servers = Object.fromEntries(chosen.map((project) => [project, allServers[project]]))

const uses: Record<Project, { wanted: (path: string) => boolean; device: string }> = {
  chromium: { wanted: (path) => !isPhoneSpec(path), device: 'Desktop Chrome' },
  firefox: { wanted: (path) => !isPhoneSpec(path), device: 'Desktop Firefox' },
  webkit: { wanted: (path) => !isPhoneSpec(path), device: 'Desktop Safari' },
  phone: { wanted: inPhoneSet, device: 'Pixel 7' },
  'phone-webkit': { wanted: inPhoneWebkitSet, device: 'iPhone 15' },
}

export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.results',
  // Only e2e/screens/checks.spec.ts compares pictures, with some it has just taken.
  snapshotPathTemplate: '{testDir}/.results/before/{arg}{ext}',
  forbidOnly: true,
  // A flaky flow must fail, not pass on a second try.
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list']],
  use: {
    headless,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  // Each project has its own server; its tests take turns on it (e2e/support/test.ts).
  webServer: webServers(servers),
  // One worker per project, so the browsers run at once; the default (half the logical CPUs)
  // leaves one waiting on a 4-vCPU CI runner.
  workers: chosen.length,
  projects: chosen.map((name) => ({
    name,
    workers: 1,
    // CI's E2E_SHARD: a part of the files and of the gate's screens (e2e/support/shard.ts).
    testMatch: testMatch(uses[name].wanted),
    use: { ...devices[uses[name].device], headless, baseURL: servers[name] },
  })),
})
