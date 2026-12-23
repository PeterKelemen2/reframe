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

function closeTopOverlay(): void {
  const top = topOverlay()
  if (top === undefined) return
  // Every open dialog and drawer hears an Escape that reaches the document: the X closes one only.
  const x = top.querySelector<HTMLElement>('.p-dialog-close-button, .p-drawer-close-button')
  if (x !== null) {
    x.click()
    return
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
}

/**
 * The Back button of Android closes the topmost dialog, drawer, popover, menu or list on a touch
 * screen instead of leaving the view under it. Only where the browser has `CloseWatcher`: an entry
 * in the history would race with the router. Returns the function that removes it.
 */
export function installBackButton(): () => void {
  const Watcher = (window as { CloseWatcher?: new () => CloseWatcher }).CloseWatcher
  if (Watcher === undefined) return () => {}
  const touch = window.matchMedia('(pointer: coarse)')
  // One at a time, made again for the overlay below: the browser closes several that were made
  // without a tap in between as one.
  let watcher: CloseWatcher | null = null
  let escaped = false

  function update(): void {
    if (!touch.matches || topOverlay() === undefined) {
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

  // PrimeVue puts its overlays at the end of the body and takes them away again.
  const observer = new MutationObserver(update)
  observer.observe(document.body, { childList: true })
  window.addEventListener('keydown', onKeydown, true)
  return () => {
    observer.disconnect()
    window.removeEventListener('keydown', onKeydown, true)
    watcher?.destroy()
    watcher = null
  }
}
