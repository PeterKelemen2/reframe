import type { Page } from '@playwright/test'

/**
 * The errors and warnings that the page writes to the console, and its uncaught exceptions, in a
 * list that grows. Before the first `goto`.
 */
export function watchConsole(page: Page): readonly string[] {
  const seen: string[] = []
  page.on('console', (message) => {
    const type = message.type()
    if (type === 'error' || type === 'warning') seen.push(`${type}: ${message.text()}`)
  })
  page.on('pageerror', (error) => seen.push(`exception: ${error.message}`))
  return seen
}
