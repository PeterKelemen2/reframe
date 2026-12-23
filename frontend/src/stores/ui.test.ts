import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'

import { previewServer } from '@/components/preview/testing'

import { useEditorStore } from './editor'
import { useUiStore } from './ui'

describe('ui.reveal', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('opens the advanced panel for an advanced option and for the custom parameters', () => {
    const ui = useUiStore()
    ui.reveal('video.advanced.bframes')
    expect([ui.activeTab, ui.advancedOpen]).toEqual(['video', true])

    ui.advancedOpen = false
    ui.reveal('video.custom_params')
    expect(ui.advancedOpen).toBe(true)
  })

  it('leaves the advanced panel closed for the other video fields', () => {
    const ui = useUiStore()
    ui.reveal('video.encoder')
    expect([ui.activeTab, ui.advancedOpen]).toEqual(['video', false])
  })
})

describe('ui.part', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('is the editor after a file opens, and the sources after the file is gone', async () => {
    previewServer()
    const ui = useUiStore()
    const editor = useEditorStore()
    expect(ui.part).toBe('sources')
    await editor.open('movie')
    await nextTick()
    expect(ui.part).toBe('edit')

    ui.part = 'preview'
    editor.set('/video/encoder', 'libx264')
    await nextTick()
    expect(ui.part).toBe('preview')
    await editor.open('other')
    await nextTick()
    expect(ui.part).toBe('edit')
    editor.close()
    await nextTick()
    expect(ui.part).toBe('sources')
  })

  it('goes to the editor with a field to show', () => {
    const ui = useUiStore()
    ui.part = 'preview'
    ui.reveal('video.encoder')
    expect(ui.part).toBe('edit')
  })
})
