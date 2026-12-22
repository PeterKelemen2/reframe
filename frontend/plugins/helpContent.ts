/**
 * Turns the user docs (`docs/user`) into the content of the app's Help panel: one HTML text per
 * page and one search entry per section. The same files are read on GitHub and on the hosted
 * docs site, so what only one of the three can show is a problem.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { URL } from 'node:url'

import GithubSlugger from 'github-slugger'
import MarkdownIt, { type Token } from 'markdown-it'

import type { HelpContent, HelpPage, HelpSection } from '../src/components/help/types'

export const PAGES_FILE = 'pages.json'

/** Stands in a page's HTML where the bundler puts the address of image `index`. */
export function imageMark(index: number): string {
  return `%%HELP_IMAGE_${index}%%`
}

export interface RenderedHelp extends HelpContent {
  /** The images the pages show, as absolute paths; `imageMark` gives the place of each. */
  images: string[]
  /** What a reader would find broken, one line each. */
  problems: string[]
}

/** The page's title is under the panel's own heading, so every level moves down by two. */
const HEADING_SHIFT = 2

/** A longer first column, or one beside more columns, needs its line breaks. */
const LABEL_LENGTH = 24
const LABEL_TABLE_COLUMNS = 4

interface Link {
  page: string
  href: string
}

function plainText(token: Token): string {
  return (token.children ?? [])
    .map((child) => {
      if (child.type === 'softbreak' || child.type === 'hardbreak') return ' '
      return child.type === 'text' || child.type === 'code_inline' ? child.content : ''
    })
    .join('')
}

/** Marks the tables whose first column is short names: the panel keeps those on one line. */
function markLabelTables(tokens: readonly Token[]): void {
  let table: Token | null = null
  let columns = 0
  let column = 0
  let longest = 0
  tokens.forEach((token, index) => {
    if (token.type === 'table_open') {
      table = token
      columns = 0
      longest = 0
    } else if (token.type === 'tr_open') {
      column = 0
    } else if (token.type === 'th_open' || token.type === 'td_open') {
      if (column === 0) longest = Math.max(longest, plainText(tokens[index + 1]!).length)
      column += 1
      columns = Math.max(columns, column)
    } else if (token.type === 'table_close') {
      if (columns <= LABEL_TABLE_COLUMNS && longest <= LABEL_LENGTH) {
        table?.attrSet('class', 'help-panel__labels')
      }
      table = null
    }
  })
}

function readGroups(dir: string): { title: string; pages: string[] }[] {
  return JSON.parse(readFileSync(join(dir, PAGES_FILE), 'utf8')) as {
    title: string
    pages: string[]
  }[]
}

/** Renders every page that `pages.json` in `dir` names. `linkHosts`: where links may lead. */
export function renderHelp(dir: string, linkHosts: readonly string[]): RenderedHelp {
  const problems: string[] = []
  const images: string[] = []
  const links: Link[] = []
  const anchors = new Map<string, Set<string>>()
  const pages: HelpPage[] = []
  const sections: HelpSection[] = []

  const groups = readGroups(dir)
  const listed = new Set(groups.flatMap((group) => group.pages))
  const files = readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .map((name) => basename(name, '.md'))
  for (const id of files.toSorted()) {
    if (!listed.has(id)) problems.push(`${id}.md: not in ${PAGES_FILE}`)
  }

  function imageSource(page: string, source: string): string {
    const path = resolve(dir, source)
    if (/^[a-z]+:/i.test(source) || !path.startsWith(resolve(dir) + sep) || !existsSync(path)) {
      problems.push(`${page}.md: no image ${source} in docs/user`)
      return ''
    }
    if (!images.includes(path)) images.push(path)
    return imageMark(images.indexOf(path))
  }

  function linkAttributes(page: string, href: string): [string, string][] {
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) {
      const url = URL.parse(href)
      if (url?.protocol !== 'https:' || !linkHosts.includes(url.host)) {
        problems.push(`${page}.md: the desktop app does not open ${href}`)
      }
      return [
        ['href', href],
        ['target', '_blank'],
        ['rel', 'noopener noreferrer'],
        ['data-help-external', ''],
      ]
    }
    links.push({ page, href })
    const [file = '', anchor = ''] = href.split('#')
    const target = file === '' ? page : basename(file, '.md')
    return [
      ['href', `#help/${target}${anchor && `/${anchor}`}`],
      ['data-help-page', target],
      ['data-help-anchor', anchor],
    ]
  }

  function renderPage(id: string, group: string): void {
    const md = new MarkdownIt({ html: false })
    const slugger = new GithubSlugger()
    const tokens = md.parse(readFileSync(join(dir, `${id}.md`), 'utf8'), {})
    const ids = new Set<string>()
    anchors.set(id, ids)
    let title = ''
    let section: HelpSection | null = null

    tokens.forEach((token, index) => {
      if (token.type === 'heading_open') {
        const level = Number(token.tag.slice(1))
        const heading = plainText(tokens[index + 1]!)
        const anchor = slugger.slug(heading)
        ids.add(anchor)
        if (level === 1) {
          if (title !== '') problems.push(`${id}.md: more than one title (# ${heading})`)
          title ||= heading
        }
        section = {
          id: `${id}#${anchor}`,
          page: id,
          anchor: level === 1 ? '' : anchor,
          title: title || heading,
          heading: level === 1 ? '' : heading,
          text: '',
        }
        sections.push(section)
        const tag = `h${Math.min(level + HEADING_SHIFT, 6)}`
        token.tag = tag
        tokens[index + 2]!.tag = tag
        token.attrSet('data-anchor', anchor)
        token.attrSet('tabindex', '-1')
        return
      }
      if (section === null) {
        if (index === 0) problems.push(`${id}.md: does not start with a title`)
        return
      }
      if (token.type === 'fence' || token.type === 'code_block') section.text += ` ${token.content}`
      if (token.type !== 'inline' || tokens[index - 1]?.type === 'heading_open') return
      section.text += ` ${plainText(token)}`
    })

    for (const token of tokens) {
      if (token.type !== 'inline') continue
      for (const child of token.children ?? []) {
        if (child.type === 'text' && /<\/?[a-z][^>]*>|<!--/i.test(child.content)) {
          problems.push(`${id}.md: raw HTML: ${child.content.trim()}`)
        }
        if (child.type === 'image') {
          child.attrSet('src', imageSource(id, String(child.attrGet('src') ?? '')))
        }
        if (child.type === 'link_open') {
          const href = String(child.attrGet('href') ?? '')
          child.attrs = null
          for (const [name, value] of linkAttributes(id, href)) child.attrSet(name, value)
        }
      }
    }
    // The hosted site's generator runs double braces as code, in code spans too.
    for (const token of tokens) {
      if (token.type !== 'fence' && token.content.includes('{{')) {
        problems.push(`${id}.md: {{ is not shown as text on the hosted site`)
      }
    }
    markLabelTables(tokens)
    const html = md.renderer.render(tokens, md.options, {})
    pages.push({ id, title, group, html })
  }

  for (const group of groups) {
    for (const id of group.pages) {
      if (files.includes(id)) renderPage(id, group.title)
      else problems.push(`${PAGES_FILE}: no page ${id}.md`)
    }
  }

  for (const { page, href } of links) {
    const [file = '', anchor = ''] = href.split('#')
    const target = file === '' ? page : file.replace(/^\.\//, '')
    const known = anchors.get(file === '' ? page : basename(target, '.md'))
    if (file !== '' && (!target.endsWith('.md') || target.includes('/') || known === undefined)) {
      problems.push(`${page}.md: dead link ${href}`)
    } else if (anchor !== '' && !known?.has(anchor)) {
      problems.push(`${page}.md: no heading for ${href}`)
    }
  }

  for (const section of sections) section.text = section.text.replace(/\s+/g, ' ').trim()
  return { pages, sections, images, problems }
}
