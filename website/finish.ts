/**
 * Completes `dist/`, the folder that GitHub Pages publishes, after VitePress has written
 * `dist/docs/`, and fails on what a reader would find broken: VitePress does not report a link
 * to a missing heading.
 */
import { copyFileSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { URL } from 'node:url'

const DIST = resolve(import.meta.dirname, 'dist')
const DOCS = join(DIST, 'docs')
const PAGES = resolve(import.meta.dirname, '../docs/user/pages.json')
const SITE = 'https://reframe.petidev.hu'

copyFileSync(join(import.meta.dirname, 'root/index.html'), join(DIST, 'index.html'))
// GitHub Pages looks for the 404 page at the root only.
copyFileSync(join(DOCS, '404.html'), join(DIST, '404.html'))

const problems: string[] = []
const files = readdirSync(DIST, { recursive: true, encoding: 'utf8' }).map((file) =>
  file.replaceAll('\\', '/'),
)

const listed = (JSON.parse(readFileSync(PAGES, 'utf8')) as { pages: string[] }[]).flatMap(
  (group) => group.pages,
)
for (const id of listed) {
  if (!files.includes(`docs/${id}.html`)) problems.push(`no page docs/${id}.html`)
}

const html = new Map(
  files
    .filter((file) => file.endsWith('.html'))
    .map((file) => [file, readFileSync(join(DIST, file), 'utf8')]),
)
const ids = new Map(
  [...html].map(([file, text]) => [
    file,
    new Set([...text.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1])),
  ]),
)

/** The file that GitHub Pages serves for a path. */
function served(path: string): string | undefined {
  const file = path.replace(/^\//, '')
  const choices = file === '' || file.endsWith('/') ? [`${file}index.html`] : [file, `${file}.html`]
  return choices.find((choice) => files.includes(choice))
}

let links = 0
for (const [file, text] of html) {
  for (const [tag, name] of text.matchAll(/<([a-z]+)\s[^>]*>/g)) {
    const address = /\s(?:href|src)="([^"]*)"/.exec(tag)?.[1]
    if (address === undefined) continue
    const url = new URL(address.replaceAll('&amp;', '&'), `${SITE}/${file}`)
    if (url.origin !== SITE) {
      if (name !== 'a') problems.push(`${file}: loads ${address}`)
      continue
    }
    links += 1
    const target = served(url.pathname)
    const anchor = decodeURIComponent(url.hash.slice(1))
    if (target === undefined) problems.push(`${file}: dead link ${address}`)
    else if (anchor !== '' && !ids.get(target)?.has(anchor)) {
      problems.push(`${file}: no heading for ${address}`)
    }
  }
}

for (const file of files.filter((name) => name.endsWith('.css'))) {
  const css = readFileSync(join(DIST, file), 'utf8')
  for (const [, address] of css.matchAll(/(?:url\(|@import\s+)["']?((?:https?:)?\/\/[^"')]+)/g)) {
    problems.push(`${file}: loads ${address}`)
  }
}

if (problems.length > 0) {
  console.error(`The site has problems:\n${problems.join('\n')}`)
  process.exit(1)
}
console.log(`${html.size} pages, ${links} links: no problem`)
