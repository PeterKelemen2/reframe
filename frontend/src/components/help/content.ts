import type { HelpResult } from './search'
import type { HelpPage } from './types'

export interface Help {
  pages: HelpPage[]
  search: (query: string) => HelpResult[]
}

let loaded: Promise<Help> | null = null

async function load(): Promise<Help> {
  const [{ pages, sections }, { createHelpSearch }] = await Promise.all([
    import('virtual:reframe-help'),
    import('./search'),
  ])
  return { pages, search: createHelpSearch(sections) }
}

/** The pages and their search, loaded with the first call. A failed load is tried again. */
export function loadHelp(): Promise<Help> {
  loaded ??= load().catch((error: unknown) => {
    loaded = null
    throw error
  })
  return loaded
}
