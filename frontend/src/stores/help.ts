import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface HelpPlace {
  page: string
  /** A heading of the page; empty for its start. */
  anchor: string
}

interface Visited extends HelpPlace {
  scroll: number
}

/** The Help panel: open or not, and where the reader is, which it keeps while it is closed. */
export const useHelpStore = defineStore('help', () => {
  const open = ref(false)
  /** The panel is to show the heading of `place`, not the place it was scrolled to. */
  const toHeading = ref(false)
  /** `null` until the first page shows. */
  const place = ref<HelpPlace | null>(null)
  /** How far the page is scrolled, in pixels. */
  const scroll = ref(0)
  const query = ref('')
  const visited = ref<Visited[]>([])

  function show(): void {
    open.value = true
  }

  function close(): void {
    open.value = false
  }

  function goTo(next: HelpPlace): void {
    if (place.value !== null) visited.value.push({ ...place.value, scroll: scroll.value })
    place.value = { ...next }
    scroll.value = 0
  }

  /** Opens the panel at a heading, from anywhere in the app. */
  function showAt(next: HelpPlace): void {
    goTo(next)
    toHeading.value = true
    show()
  }

  /** To the page and the scroll position before the last `goTo`. */
  function back(): void {
    const last = visited.value.pop()
    if (last === undefined) return
    place.value = { page: last.page, anchor: last.anchor }
    scroll.value = last.scroll
  }

  return { open, place, scroll, query, visited, toHeading, show, close, goTo, showAt, back }
})
