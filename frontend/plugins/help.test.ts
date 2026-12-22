import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { HELP_DIR, helpModule, linkHosts } from './help'
import { renderHelp } from './helpContent'

const HOSTS = ['github.com']
const made: string[] = []

afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true })
})

/** A docs folder with these pages, all of them listed, and one image. */
function docs(pages: Record<string, string>, listed = Object.keys(pages)): string {
  const dir = mkdtempSync(join(tmpdir(), 'reframe-help-'))
  made.push(dir)
  mkdirSync(join(dir, 'images'))
  writeFileSync(join(dir, 'images', 'a.png'), 'png')
  for (const [id, text] of Object.entries(pages)) writeFileSync(join(dir, `${id}.md`), text)
  writeFileSync(join(dir, 'pages.json'), JSON.stringify([{ title: 'All', pages: listed }]))
  return dir
}

function problemsOf(text: string): string[] {
  return renderHelp(docs({ a: `# A\n\n${text}\n`, b: '# B\n\n## Two\n' }), HOSTS).problems
}

describe('the user docs', () => {
  it('have no broken link, image or page', () => {
    const { pages, problems } = renderHelp(HELP_DIR, linkHosts())
    expect(problems).toEqual([])
    expect(pages.map((page) => page.id)).toContain('ffmpeg')
  })
})

describe('a problem in the docs', () => {
  it.each([
    ['a missing page', '[x](c.md)', 'a.md: dead link c.md'],
    ['a page outside the folder', '[x](../b.md)', 'a.md: dead link ../b.md'],
    ['a link to something that is no page', '[x](images/a.png)', 'a.md: dead link images/a.png'],
    ['a missing heading of a page', '[x](b.md#three)', 'a.md: no heading for b.md#three'],
    ['a missing heading of the same page', '[x](#three)', 'a.md: no heading for #three'],
    ['a missing image', '![x](images/b.png)', 'a.md: no image images/b.png in docs/user'],
    ['an image from the web', '![x](https://github.com/a.png)', 'no image https://github.com'],
    ['an image outside the folder', '![x](../../x.png)', 'a.md: no image ../../x.png'],
    ['an unlisted host', '[x](https://example.org/)', 'does not open https://example.org/'],
    ['a link without TLS', '[x](http://github.com/)', 'does not open http://github.com/'],
    ['raw inline HTML', 'some <b>bold</b> text', 'a.md: raw HTML'],
    ['raw block HTML', '<div>text</div>', 'a.md: raw HTML'],
    ['double braces', 'the {{ name }}', 'a.md: {{'],
    ['a second title', '# Again', 'a.md: more than one title'],
  ])('is reported: %s', (_, text, problem) => {
    const problems = problemsOf(text)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain(problem)
  })

  it('is reported for a page that is not listed, and a listed one that is not there', () => {
    const { problems } = renderHelp(docs({ a: '# A\n', b: '# B\n' }, ['a', 'c']), HOSTS)
    expect(problems).toEqual(['b.md: not in pages.json', 'pages.json: no page c.md'])
  })

  it('is reported for a page without a title', () => {
    expect(renderHelp(docs({ a: 'Text\n' }), HOSTS).problems).toEqual([
      'a.md: does not start with a title',
    ])
  })

  it('is none for what all readers show', () => {
    const text = [
      '[b](b.md), [two](b.md#two), [here](#a), [web](https://github.com/x), `http://<host>:1/`',
      '![x](images/a.png)',
      '| a | b |\n|---|---|\n| 1 | 2 |',
      '```\n<b>{{ x }}</b>\n```',
    ]
    expect(problemsOf(text.join('\n\n'))).toEqual([])
  })
})

describe('a rendered page', () => {
  it('gives headings the anchors of GitHub', () => {
    const text =
      "# A\n\n## 2 passes & C++/CLI: what's new?\n\n## Same\n\n## Same\n\n## `code` *it*\n"
    const { sections } = renderHelp(docs({ a: text }), HOSTS)
    expect(sections.map((section) => section.anchor)).toEqual([
      '',
      '2-passes--ccli-whats-new',
      'same',
      'same-1',
      'code-it',
    ])
  })

  it('has the text of each section for the search, without its marks', () => {
    const text =
      '# A\n\nStart **bold**\n`code`.\n\n## Two\n\n- one [link](#two)\n\n```sh\nrun it\n```\n\n| c |\n|---|\n| cell |\n'
    const { sections } = renderHelp(docs({ a: text }), HOSTS)
    expect(sections).toEqual([
      { id: 'a#a', page: 'a', anchor: '', title: 'A', heading: '', text: 'Start bold code.' },
      {
        id: 'a#two',
        page: 'a',
        anchor: 'two',
        title: 'A',
        heading: 'Two',
        text: 'one link run it c cell',
      },
    ])
  })

  it('marks its links for the panel and moves its headings under the panel’s own', () => {
    const text = '# A\n\n[b](b.md#two) [web](https://github.com/x)\n'
    const { pages } = renderHelp(docs({ a: text, b: '# B\n\n## Two\n' }), HOSTS)
    expect(pages[0]!.html).toContain('<h3 data-anchor="a" tabindex="-1">A</h3>')
    expect(pages[0]!.html).toContain('data-help-page="b" data-help-anchor="two"')
    expect(pages[0]!.html).toContain('href="https://github.com/x" target="_blank"')
  })
})

describe('the content module', () => {
  it.each([
    ['marks', 'a first column of short names', '**Keep running in tray**', '', true],
    ['does not mark', 'a first column of messages', 'A message that says what is wrong', '', false],
    ['does not mark', 'a table with many columns', 'Copy', ' a | b | c |', false],
  ])('%s %s', (_, _name, first, more, marked) => {
    const line = `|---|---|${more && '---|---|---|'}`
    const text = `| Action | Result |${more}\n${line}\n| ${first} | Text |${more}`
    const { pages } = renderHelp(docs({ a: `# A\n\n${text}\n` }), HOSTS)
    expect(pages[0]?.html).toContain(marked ? '<table class="help-panel__labels">' : '<table>')
  })

  it('imports each image once and puts its address into the page', () => {
    const { code } = helpModule(
      docs({ a: '# A\n\n![x](images/a.png) ![y](images/a.png)\n' }),
      HOSTS,
    )
    expect(code.match(/^import /gm)).toHaveLength(1)
    const runnable = code
      .replace(/^import image0 .*$/m, "const image0 = '/assets/a-1.png'")
      .replaceAll('export const', 'var')
    // oxlint-disable-next-line no-new-func -- runs the generated module
    const pages = new Function(`${runnable}; return pages`)() as { html: string }[]
    expect(pages[0]!.html.match(/src="\/assets\/a-1\.png"/g)).toHaveLength(2)
  })
})
