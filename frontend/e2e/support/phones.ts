/** A server with phones, without one that the server itself could send a message to. */
import type { Page } from '@playwright/test'

export const PUBLIC_KEY = 'gate-public-key'

export const LISTED = [
  {
    id: 'aaaaaaaaaaaaaaaa',
    name: 'Redmi 12',
    created_at: '2026-12-28T10:00:00Z',
    last_result: { ok: true, at: '2026-12-28T11:00:00Z', problem: null },
  },
  {
    id: 'bbbbbbbbbbbbbbbb',
    name: 'An old phone with a long name that needs a second line',
    created_at: '2026-12-01T10:00:00Z',
    last_result: {
      ok: false,
      at: '2026-12-28T11:00:00Z',
      problem: 'The push service did not answer.',
    },
  },
]

/** Answers the page's `GET /api/push` with the two phones. Call it before the first `goto`. */
export async function listPhones(page: Page): Promise<void> {
  await page.route('**/api/push', (route) =>
    route.fulfill({ json: { public_key: PUBLIC_KEY, devices: LISTED } }),
  )
}
