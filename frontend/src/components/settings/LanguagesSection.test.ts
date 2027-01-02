import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import { deferred } from '@/api/testing/fakes'
import type { AppSettings } from '@/api/types'
import LanguageListEditor from '@/components/language/LanguageListEditor.vue'
import { languages } from '@/components/language/testing'
import { useSettingsStore } from '@/stores/settings'
import { useSystemStore } from '@/stores/system'

import LanguagesSection from './LanguagesSection.vue'
import { defaultSettings, mountSettings, refusal, systemInfo } from './testing'

const mounted: VueWrapper[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

function withLanguages(): AppSettings {
  return {
    ...defaultSettings(),
    languages: { favourites: ['hu'] },
  } as AppSettings
}

/** A 422 with one issue at the second favourite, as the server words it. */
function tagRefusal(code: string, message: string): Response {
  const issue = { severity: 'error', code, path: 'languages.favourites.1', message, fixes: [] }
  const body = { type: 'about:blank', title: message, status: 422, code, detail: null }
  return new Response(JSON.stringify({ ...body, issues: [issue] }), {
    status: 422,
    headers: { 'Content-Type': 'application/problem+json' },
  })
}

async function mountSection(readOnly = false) {
  const result = await mountSettings(LanguagesSection, {
    info: systemInfo({ settings_read_only: readOnly }),
    setup: () => {
      useSystemStore().languages = languages()
      useSettingsStore().settings = withLanguages()
    },
  })
  result.server.document = withLanguages()
  mounted.push(result.wrapper)
  const editor = () => result.wrapper.findComponent(LanguageListEditor)
  return { ...result, editor }
}

const shown = () =>
  [...document.querySelectorAll<HTMLElement>('[data-role="item"]')].map((item) => item.dataset.tag)

describe('the Languages section', () => {
  it('shows the favourites and says that a preset chooses the tracks', async () => {
    await mountSection()
    expect(shown()).toEqual(['hu'])
    expect(document.querySelector('[data-field="favourites-help"]')?.textContent).toContain(
      'set in each preset',
    )
  })

  it('saves a change of the list at once', async () => {
    const { editor, server } = await mountSection()
    editor().vm.$emit('update:modelValue', ['de', 'fr'])
    await flushPromises()
    expect(server.patches).toEqual([
      [{ op: 'replace', path: '/languages/favourites', value: ['de', 'fr'] }],
    ])
    expect(shown()).toEqual(['de', 'fr'])
  })

  it('shows a refused list at its field and keeps the refused value', async () => {
    const { editor, server } = await mountSection()
    server.refuse = () => refusal(422, 'settings.invalid', 'The settings change is not valid')
    editor().vm.$emit('update:modelValue', ['en', 'hu'])
    await flushPromises()
    const issues = document.querySelectorAll(`[data-field="favourites"] .rf-field__issue`)
    expect([...issues].map((issue) => issue.textContent)).toEqual([
      'Error: The settings change is not valid',
    ])
    expect(document.querySelectorAll('.rf-field__issue')).toHaveLength(1)
    expect(shown()).toEqual(['en', 'hu'])
  })

  it('says in a sentence which tag the server refused, not its schema pattern', async () => {
    const { editor, server } = await mountSection()
    // The real server's answer to ["en", "pt_BR"].
    server.refuse = () =>
      tagRefusal(
        'settings.invalid',
        "The settings change is not valid: languages.favourites.1: String should match pattern '^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$'",
      )
    editor().vm.$emit('update:modelValue', ['en', 'pt_BR'])
    await flushPromises()
    const issues = document.querySelectorAll(`[data-field="favourites"] .rf-field__issue`)
    expect([...issues].map((issue) => issue.textContent)).toEqual([
      'Error: The server did not accept “pt_BR”: a language tag is letters and digits in parts joined by hyphens, such as hu, pt-BR or sr-Latn.',
    ])
  })

  it('keeps the words of another refusal of one tag', async () => {
    const { editor, server } = await mountSection()
    server.refuse = () => tagRefusal('settings.other', 'Not this one')
    editor().vm.$emit('update:modelValue', ['en', 'pt_BR'])
    await flushPromises()
    const issues = document.querySelectorAll(`[data-field="favourites"] .rf-field__issue`)
    expect([...issues].map((issue) => issue.textContent)).toEqual(['Error: Not this one'])
  })

  it('shows a change before the answer, so that a second change builds on the first', async () => {
    const { editor, server } = await mountSection()
    const answer = deferred()
    server.on('PUT /api/settings', async ({ body }) => {
      await answer.promise
      const ops = body as { path: string; value: string[] }[]
      const next = structuredClone(server.document)
      next.languages = { ...next.languages, favourites: ops[0]!.value }
      server.document = next
      return { settings: next, changes: [], saved: true, warnings: [] }
    })
    editor().vm.$emit('update:modelValue', ['hu', 'de'])
    await flushPromises()
    expect(shown()).toEqual(['hu', 'de'])
    expect(editor().props('modelValue')).toEqual(['hu', 'de'])
    answer.resolve()
    await flushPromises()
    expect(shown()).toEqual(['hu', 'de'])
  })

  it('is read-only when the settings are', async () => {
    const { editor } = await mountSection(true)
    expect(editor().props('disabled')).toBe(true)
  })
})
