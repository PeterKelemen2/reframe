import { createPinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'

import { EDITOR_TABS } from '@/components/editor/tabs/registry'
import { mountShell } from '@/components/shell/testing'
import app from '@/i18n/messages/en/app.json'
import shell from '@/i18n/messages/en/shell.json'
import { useSystemStore } from '@/stores/system'

import page from '../../../docs/user/keyboard.md?raw'
import { useShortcuts } from './useShortcuts'

const editor = { canUndo: true, canRedo: true, undo: () => {}, redo: () => {} }
vi.mock('@/stores/editor', () => ({ useEditorStore: () => editor }))
vi.mock('@/stores/sources', () => ({ useSourcesStore: () => ({ pick: () => Promise.resolve() }) }))
vi.mock('./useQueueActions', () => ({
  useQueueActions: () => ({ addCurrent: () => Promise.resolve() }),
}))

/** `[name on the page, KeyboardEvent.key, KeyboardEvent.code]` of the keys a shortcut can use. */
const KEYS: [string, string, string][] = [
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter): [string, string, string] => [
    letter,
    letter.toLowerCase(),
    `Key${letter}`,
  ]),
  ...[...'0123456789'].map((digit): [string, string, string] => [digit, digit, `Digit${digit}`]),
  ...Array.from({ length: 12 }, (_, index): [string, string, string] => {
    const name = `F${index + 1}`
    return [name, name, name]
  }),
  ...['Enter', 'Escape', 'Tab', 'Delete', 'Backspace', 'Home', 'End', 'PageUp', 'PageDown'].map(
    (name): [string, string, string] => [name, name, name],
  ),
  ...['Left', 'Right', 'Up', 'Down'].map((name): [string, string, string] => [
    name,
    `Arrow${name}`,
    `Arrow${name}`,
  ]),
  ['Space', ' ', 'Space'],
  ...[...",./;=-[]'`\\"].map((sign): [string, string, string] => [sign, sign, '']),
]
const MODIFIERS = ['Ctrl', 'Alt', 'Shift'] as const

/** Every key combination that the app takes away from the browser in the workspace. */
function takenKeys(): string[] {
  const taken: string[] = []
  for (const [name, key, code] of KEYS) {
    for (let mask = 0; mask < 2 ** MODIFIERS.length; mask++) {
      const held = MODIFIERS.filter((_, bit) => (mask & (1 << bit)) !== 0)
      const event = new KeyboardEvent('keydown', {
        key: held.includes('Shift') && key.length === 1 ? key.toUpperCase() : key,
        code,
        ctrlKey: held.includes('Ctrl'),
        altKey: held.includes('Alt'),
        shiftKey: held.includes('Shift'),
        bubbles: true,
        cancelable: true,
      })
      document.body.dispatchEvent(event)
      if (event.defaultPrevented) taken.push([...held, name].join('+'))
    }
  }
  return taken
}

/** The first table of the help page: one row for each shortcut. */
function documented(): { keys: string[]; text: string }[] {
  const section = page.split(/^## /m).find((part) => part.startsWith('Shortcuts of the app\n'))
  const rows = (section ?? '').split('\n').filter((line) => line.startsWith('| `'))
  return rows.map((row) => {
    const [keys = '', text = ''] = row.split('|').slice(1)
    return { keys: [...keys.matchAll(/`([^`]+)`/g)].map((match) => match[1]!), text }
  })
}

it('the keyboard page of the help lists exactly the shortcuts of the app', async () => {
  const Host = defineComponent({
    setup() {
      useShortcuts()
      return () => null
    },
  })
  const { wrapper } = await mountShell(Host, {
    path: '/',
    pinia: createPinia(),
    setup: () => {
      useSystemStore().phase = 'ready'
    },
  })
  const taken = takenKeys()
  wrapper.unmount()

  const rows = documented()
  expect(rows.flatMap((row) => row.keys).toSorted()).toEqual(taken.toSorted())
  expect(taken).toEqual(expect.arrayContaining(Object.values(shell.keys)))
  for (const tab of EDITOR_TABS) {
    const row = rows.find(({ keys }) => keys.includes(`Ctrl+${tab.shortcut}`))
    expect(row?.text).toContain(`**${app.tabs[tab.id]}**`)
  }
})
