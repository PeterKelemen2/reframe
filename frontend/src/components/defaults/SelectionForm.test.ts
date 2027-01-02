import { flushPromises, type VueWrapper } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import LanguageListEditor from '@/components/language/LanguageListEditor.vue'
import { languages } from '@/components/language/testing'
import { mountShell } from '@/components/shell/testing'
import { useDefaultsStore } from '@/stores/defaults'
import { useSystemStore } from '@/stores/system'

import { completeAudio, completeSubtitles } from './model'
import SelectionForm from './SelectionForm.vue'

const mounted: VueWrapper[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

async function mountForm(kind: 'audio' | 'subtitles') {
  const { wrapper } = await mountShell(SelectionForm, {
    setup: () => {
      useSystemStore().languages = languages()
      const defaults = useDefaultsStore()
      defaults.kind = kind
      defaults.audio = completeAudio(undefined)
      defaults.subtitles = completeSubtitles(undefined)
    },
  })
  mounted.push(wrapper)
  return {
    async list(tags: string[]) {
      wrapper.findComponent(LanguageListEditor).vm.$emit('update:modelValue', tags)
      await flushPromises()
    },
    hint: () => wrapper.find('.defaults-selection__hint').text(),
  }
}

describe('the selection settings', () => {
  it('say that every track is kept until a language is listed', async () => {
    const { list, hint } = await mountForm('audio')
    const defaults = useDefaultsStore()
    expect(hint()).toContain('every audio track is kept')
    await list(['hu', 'en'])
    expect(defaults.audio!.selection!.languages).toEqual(['hu', 'en'])
    expect(defaults.subtitles!.selection!.languages).toBeNull()
    expect(hint()).toBe('')
    await list([])
    expect(defaults.audio!.selection!.languages).toBeNull()
  })

  it('edit the subtitle defaults in the subtitle dialog', async () => {
    const { list, hint } = await mountForm('subtitles')
    const defaults = useDefaultsStore()
    expect(hint()).toContain('every subtitle track is kept')
    await list(['de'])
    expect(defaults.subtitles!.selection!.languages).toEqual(['de'])
    expect(defaults.audio!.selection!.languages).toBeNull()
  })
})
