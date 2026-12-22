import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { slug } from 'github-slugger'
import { defineConfig } from 'vitepress'

const DOCS = resolve(import.meta.dirname, '../../docs/user')
const BASE = '/docs/'
const REPOSITORY = 'https://github.com/PeterKelemen2/reframe'

const groups = JSON.parse(readFileSync(join(DOCS, 'pages.json'), 'utf8')) as {
  title: string
  pages: string[]
}[]

function pageTitle(id: string): string {
  return readFileSync(join(DOCS, `${id}.md`), 'utf8')
    .split('\n', 1)[0]!
    .replace(/^# /, '')
}

export default defineConfig({
  srcDir: DOCS,
  outDir: resolve(import.meta.dirname, '../dist/docs'),
  base: BASE,
  lang: 'en',
  title: 'Reframe',
  description: 'The user docs of Reframe, a video transcoder for films and TV seasons.',
  cleanUrls: true,
  // Links and anchors are the ones of GitHub, where the same files are read.
  markdown: {
    anchor: { slugify: slug },
    html: false,
    languageAlias: { caddy: 'txt' }, // the highlighter has no Caddyfile
  },
  head: [['link', { rel: 'icon', href: `${BASE}favicon.svg`, type: 'image/svg+xml' }]],
  vite: {
    publicDir: resolve(import.meta.dirname, '../../frontend/public'),
    plugins: [
      {
        // The pages are outside this package: what they import is looked up from here.
        name: 'reframe-docs-imports',
        enforce: 'pre',
        resolveId(id, importer) {
          if (!importer?.startsWith(DOCS) || !/^vue(\/|$)/.test(id)) return undefined
          return this.resolve(id, import.meta.filename, { skipSelf: true })
        },
      },
    ],
  },
  themeConfig: {
    logo: '/favicon.svg',
    search: { provider: 'local' },
    outline: [2, 3],
    sidebar: groups.map((group) => ({
      text: group.title,
      items: group.pages.map((id) => ({
        text: pageTitle(id),
        link: id === 'index' ? '/' : `/${id}`,
      })),
    })),
    nav: [
      { text: 'Download', link: `${REPOSITORY}/releases/latest` },
      { text: 'GitHub', link: REPOSITORY },
    ],
  },
})
