import MiniSearch from 'minisearch'

import type { HelpSection } from './types'

export interface HelpResult {
  id: string
  page: string
  anchor: string
  title: string
  heading: string
  /** The text around the first word found. */
  excerpt: string
}

const MAX_RESULTS = 20
const EXCERPT_BEFORE = 40
const EXCERPT_LENGTH = 100

function excerptOf(text: string, words: string[]): string {
  const lower = text.toLowerCase()
  const found = words.map((word) => lower.indexOf(word)).filter((at) => at !== -1)
  const near = found.length === 0 ? 0 : Math.max(0, Math.min(...found) - EXCERPT_BEFORE)
  const start = near === 0 ? 0 : text.indexOf(' ', near) + 1
  const end = start + EXCERPT_LENGTH
  const cut = end >= text.length ? text.length : Math.max(text.lastIndexOf(' ', end), start + 1)
  return `${start > 0 ? '… ' : ''}${text.slice(start, cut)}${cut < text.length ? ' …' : ''}`
}

/** A search over the sections: the start of a word is enough, and small typing errors match. */
export function createHelpSearch(sections: HelpSection[]): (query: string) => HelpResult[] {
  const index = new MiniSearch<HelpSection>({
    fields: ['heading', 'title', 'text'],
    searchOptions: {
      boost: { heading: 3, title: 2 },
      prefix: true,
      fuzzy: (term) => (term.length > 3 ? 0.2 : false),
    },
  })
  index.addAll(sections)
  const byId = new Map(sections.map((section) => [section.id, section]))

  return (query) => {
    const every = index.search(query, { combineWith: 'AND' })
    // A question has words that no section has ("how do I …"): then any of the words counts.
    const hits = every.length > 0 ? every : index.search(query, { combineWith: 'OR' })
    return hits.slice(0, MAX_RESULTS).flatMap((hit) => {
      const section = byId.get(String(hit.id))
      if (section === undefined) return []
      const { id, page, anchor, title, heading, text } = section
      return [{ id, page, anchor, title, heading, excerpt: excerptOf(text, hit.terms) }]
    })
  }
}
