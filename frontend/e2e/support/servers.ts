import { delimiter } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { PlaywrightTestConfig } from '@playwright/test'

import { pinnedTools } from '../../src/editor/testing/tools.mjs'

/** The page reads it from `#token=…`; the server is started with it. */
export const TOKEN = 'reframe-e2e-token'

const E2E = fileURLToPath(new URL('../', import.meta.url))
const DEV_SERVER = fileURLToPath(new URL('../../../scripts/dev-server.py', import.meta.url))
// Hardware test encodes fail with a captured real error; every other call runs the real tools,
// so the encoder states are the same on every machine.
const SCENARIO = `${E2E}fake-ffmpeg.json`
// Hardware test encodes on: without them a hardware encoder is only "not tested".
const SETTINGS = `${E2E}settings.json`
// Flow 2's season folder: twelve episodes, E05 with an extra track, E11 without the dub.
// Flow 4's letterbox: black bars to crop. The accessibility gate's external subtitle.
const FIXTURES = ['multitrack', 'Anime.Show.S01.BluRay.x264-GRP', 'letterbox', 'text-subs.en.srt']
const DEFAULT_FIRST_PORT = 8750
// Nothing listens there: no server of the suite may ask GitHub for the FFmpeg releases.
export const NO_RELEASES = 'http://127.0.0.1:9/releases'
// Longer than dev-server.py's own stop (10 s), so the home is removed before Playwright's
// SIGKILL. Shorter than Playwright's 30 s exit.
const STOP_TIMEOUT = 20_000

/**
 * The first server's port: `REFRAME_E2E_PORT`, so that several runs can share a machine. Throws
 * on a value that is not a port, which would otherwise start the servers on a wrong one.
 */
export function firstPort(env: Record<string, string | undefined> = process.env): number {
  const raw = env.REFRAME_E2E_PORT?.trim()
  if (raw === undefined || raw === '') return DEFAULT_FIRST_PORT
  const port = Number(raw)
  if (!/^\d+$/.test(raw) || port < 1 || port > 65_534) {
    throw new Error(`REFRAME_E2E_PORT is not a port: ${raw}`)
  }
  return port
}

/**
 * The base URL of each browser project's own server, on consecutive ports from `first`, so
 * that one project's queue never shows in the other's.
 */
export function projectServers<P extends string>(
  projects: readonly P[],
  first: number = firstPort(),
): Record<P, string> {
  return Object.fromEntries(
    projects.map((project, index) => [project, `http://127.0.0.1:${first + index}`]),
  ) as Record<P, string>
}

function quote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`
}

/** The PATH of the servers: the pinned FFmpeg first when there is one, for the fake's `exec`. */
export function toolsPath(): Record<string, string> {
  const tools = pinnedTools()
  if (tools === null) return {}
  return { PATH: [tools, process.env.PATH].filter(Boolean).join(delimiter) }
}

export interface ServerOptions {
  /** A folder of its own that is empty or missing, for a suite whose pages show its path. */
  home?: string
  /** The settings to start with, in place of `settings.json`. */
  settings?: string
  /** More names of `testdata/media` for the media root. */
  fixtures?: readonly string[]
}

/**
 * The `webServer` entries: `scripts/dev-server.py` for each project. Playwright starts them one
 * after the other, so the first one builds `dist/` for all.
 */
export function webServers(
  servers: Record<string, string>,
  options: (project: string) => ServerOptions = () => ({}),
): Extract<NonNullable<PlaywrightTestConfig['webServer']>, readonly unknown[]> {
  return Object.entries(servers).map(([project, baseURL], index) => {
    const { home, settings = SETTINGS, fixtures = [] } = options(project)
    const start = [
      'uv run python',
      quote(DEV_SERVER),
      `--port ${new URL(baseURL).port}`,
      `--token ${TOKEN}`,
      `--fixtures ${[...FIXTURES, ...fixtures].join(',')}`,
      // Makes the output root a media root too, so a flow can probe its job's output.
      '--output-fixtures chapters',
      `--fake-ffmpeg ${quote(SCENARIO)}`,
      `--settings ${quote(settings)}`,
      ...(home === undefined ? [] : [`--home ${quote(home)}`]),
      `--releases-url ${NO_RELEASES}`,
    ].join(' ')
    return {
      name: project,
      command: index === 0 ? `npm run build:web && ${start}` : start,
      url: `${baseURL}/api/health`,
      env: toolsPath(),
      reuseExistingServer: false,
      timeout: 120_000,
      gracefulShutdown: { signal: 'SIGTERM', timeout: STOP_TIMEOUT },
      // The server logs every request; DEBUG=pw:webserver shows its output.
      stdout: 'ignore',
      stderr: 'ignore',
    }
  })
}
