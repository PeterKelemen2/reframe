import { fileURLToPath } from 'node:url'

import { defineConfig, devices, type Project as PlaywrightProject } from '@playwright/test'

import type { Project } from './e2e/screens/types'
import { projectServers, webServers } from './e2e/support/servers'

// Pictures of every screen (scripts/screenshots.sh, e2e/screens/README.md).

const PROJECTS = ['desktop', 'phone', 'tablet', 'compact', 'sandbox'] as const satisfies Project[]
const FIRST_PORT = Number(process.env.REFRAME_SCREENS_PORT ?? 8790)

const names = (process.env.REFRAME_SCREENS_PROJECTS ?? '').split(',').filter((name) => name !== '')
const unknown = names.filter((name) => !(PROJECTS as readonly string[]).includes(name))
if (unknown.length > 0) {
  throw new Error(`No project ${unknown.join(', ')}; there are ${PROJECTS.join(', ')}`)
}
const chosen = PROJECTS.filter((project) => names.length === 0 || names.includes(project))

const allServers = projectServers(PROJECTS, FIRST_PORT)
/** Vite's dev server: the production build leaves the sandbox out. */
const VITE_PORT = FIRST_PORT + PROJECTS.length
const servers = Object.fromEntries(chosen.map((project) => [project, allServers[project]]))

const window = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } }
const uses: Record<(typeof PROJECTS)[number], PlaywrightProject['use']> = {
  desktop: window,
  phone: devices['Pixel 7'],
  tablet: { ...window, viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true },
  compact: window,
  sandbox: window,
}

export default defineConfig({
  testDir: './e2e/screens',
  testMatch: '**/*.shots.ts',
  outputDir: './e2e/.screens/results',
  snapshotPathTemplate: '{testDir}/../.screens/before/{arg}{ext}',
  // Only scripts/screenshots.sh --keep writes the pictures to compare with.
  updateSnapshots: 'none',
  forbidOnly: true,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 20_000, toMatchSnapshot: { threshold: 0.2, maxDiffPixels: 0 } },
  reporter: [['./e2e/screens/gallery.ts']],
  use: { headless: true, locale: 'en-GB', timezoneId: 'Europe/Budapest', trace: 'off' },
  webServer: [
    ...webServers(servers, (project) => ({
      // The pages show these paths, so they are the same in each run.
      home: `/tmp/reframe-screens-${project}`,
      fixtures: ['hdr10'],
      settings:
        project === 'compact'
          ? fileURLToPath(new URL('./e2e/screens/compact.json', import.meta.url))
          : undefined,
    })),
    ...(chosen.includes('sandbox')
      ? [
          {
            name: 'vite',
            command: 'node node_modules/vite/bin/vite.js',
            url: `http://127.0.0.1:${VITE_PORT}`,
            env: { REFRAME_DEV_BACKEND: allServers.sandbox, REFRAME_DEV_PORT: String(VITE_PORT) },
            reuseExistingServer: false,
          },
        ]
      : []),
  ],
  // More browsers at once take more memory than a laptop with 12 GB has left.
  workers: 3,
  projects: chosen.map((name) => ({
    name,
    workers: 1,
    grep: new RegExp(`@${name}\\b`),
    use: {
      ...uses[name],
      baseURL: name === 'sandbox' ? `http://127.0.0.1:${VITE_PORT}` : servers[name],
    },
  })),
})
