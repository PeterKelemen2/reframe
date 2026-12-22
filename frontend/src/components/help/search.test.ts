import { describe, expect, it } from 'vitest'

import { createHelpSearch } from './search'
import type { HelpSection } from './types'

function section(page: string, heading: string, text: string): HelpSection {
  const anchor = heading.toLowerCase().replaceAll(' ', '-')
  return { id: `${page}#${anchor}`, page, anchor, title: `The ${page} page`, heading, text }
}

const search = createHelpSearch([
  section('ffmpeg', 'Without internet', 'Copy the archive from another computer.'),
  section('ffmpeg', 'Docker', 'The image downloads the archive. Without internet, use a file.'),
  section(
    'batch',
    'Commentary tracks',
    `${'Long text before it. '.repeat(20)}Keep the commentary.`,
  ),
])

describe('the help search', () => {
  it('ranks a section with the words in its heading first', () => {
    expect(search('without internet').map((result) => result.id)).toEqual([
      'ffmpeg#without-internet',
      'ffmpeg#docker',
    ])
  })

  it.each(['comment', 'comentary', 'COMMENTARY'])('finds "%s"', (query) => {
    expect(search(query)[0]?.id).toBe('batch#commentary-tracks')
  })

  it('needs every word, unless no section has them all', () => {
    expect(search('archive computer').map((result) => result.id)).toEqual([
      'ffmpeg#without-internet',
    ])
    expect(search('how do I use docker')[0]?.id).toBe('ffmpeg#docker')
  })

  it('finds nothing for unknown words or marks alone', () => {
    expect(search('zzzz')).toEqual([])
    expect(search('?!')).toEqual([])
  })

  it('shows the text around the word, cut between words', () => {
    const excerpt = search('keep')[0]!.excerpt
    expect(excerpt).toMatch(/^… .*Keep the commentary\.$/)
    expect(excerpt.length).toBeLessThan(160)
    expect(search('copy')[0]!.excerpt).toBe('Copy the archive from another computer.')
  })
})
