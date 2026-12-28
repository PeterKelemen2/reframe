import { watch } from 'vue'

import { platform } from '@/platform'
import type { AppShell } from '@/platform/types'

/** Chrome's `CloseWatcher`, which TypeScript's DOM library does not have. */
interface CloseWatcher extends EventTarget {
  /** Takes the watcher away without a `close` event. */
  destroy(): void
}

const OVERLAY = [
  '.p-dialog-mask',
  '.p-drawer-mask',
  '.p-popover',
  '.p-menu-overlay',
  '.p-contextmenu',
  '.p-select-overlay',
  '.p-multiselect-overlay',
]
  .map((name) => `body > ${name}`)
  .join(', ')

const LEAVING = '[class*="-leave-active"]'

/** The open overlay over all others: PrimeVue gives each one a higher `z-index` as it opens. */
function topOverlay(): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(OVERLAY)]
    .filter((overlay) => !overlay.matches(LEAVING) && !overlay.firstElementChild?.matches(LEAVING))
    .toSorted((a, b) => Number(b.style.zIndex) - Number(a.style.zIndex))[0]
}

/** Whether there was an overlay to close. */
export function closeTopOverlay(): boolean {
  const top = topOverlay()
  if (top === undefined) return false
  // Every open dialog and drawer hears an Escape that reaches the document: the X closes one only.
  const x = top.querySelector<HTMLElement>('.p-dialog-close-button, .p-drawer-close-button')
  if (x !== null) {
    x.click()
    return true
  }
  top.addEventListener('keydown', (event) => event.stopPropagation(), { once: true })
  const listener = top.querySelector('[role="menu"], [role="menubar"], .p-popover-content') ?? top
  listener.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }),
  )
  return true
}

/**
 * Calls `changed` when the first overlay opens and when the last one closes; one that is fading
 * out is closed. Returns the function that stops this.
 */
export function watchOverlays(changed: (open: boolean) => void): () => void {
  let open = false
  const watched = new WeakSet<Node>()

  function update(): void {
    // A dialog fades out inside the body's child, which only its classes show.
    for (const overlay of document.querySelectorAll(OVERLAY)) {
      if (watched.has(overlay)) continue
      watched.add(overlay)
      observer.observe(overlay, {
        attributes: true,
        attributeFilter: ['class'],
        childList: true,
        subtree: true,
      })
    }
    const now = topOverlay() !== undefined
    if (now === open) return
    open = now
    changed(now)
  }

  const observer = new MutationObserver(update)
  observer.observe(document.body, { childList: true })
  update()
  return () => observer.disconnect()
}

/**
 * The Back button of Android closes the topmost dialog, drawer, popover, menu or list on a touch
 * screen instead of leaving the view under it. Only where the browser has `CloseWatcher`: an entry
 * in the history would race with the router. An app that tells the page of its Back is left to do
 * so. Returns the function that removes it.
 */
export function installBackButton(app: AppShell | null = platform.app): () => void {
  const Watcher = (window as { CloseWatcher?: new () => CloseWatcher }).CloseWatcher
  if (Watcher === undefined) return () => {}
  const touch = window.matchMedia('(pointer: coarse)')
  // One at a time, made again for the overlay below: the browser closes several that were made
  // without a tap in between as one.
  let watcher: CloseWatcher | null = null
  let escaped = false

  function update(): void {
    if (!touch.matches || app?.has('back') || topOverlay() === undefined) {
      watcher?.destroy()
      watcher = null
    } else if (watcher === null) {
      watcher = new Watcher!()
      watcher.addEventListener('close', () => {
        watcher = null
        // The Escape key closes a watcher too, after the overlay has answered the key itself.
        if (!escaped) closeTopOverlay()
        setTimeout(update)
      })
    }
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    escaped = true
    setTimeout(() => (escaped = false))
  }

  // The app's answer can come after the first overlay has opened.
  const stopWatch = watch(() => app?.has('back'), update)
  // PrimeVue puts its overlays at the end of the body and takes them away again.
  const observer = new MutationObserver(update)
  observer.observe(document.body, { childList: true })
  window.addEventListener('keydown', onKeydown, true)
  return () => {
    stopWatch()
    observer.disconnect()
    window.removeEventListener('keydown', onKeydown, true)
    watcher?.destroy()
    watcher = null
  }
}
