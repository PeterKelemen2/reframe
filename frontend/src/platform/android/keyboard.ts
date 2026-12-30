const TEXT_INPUTS = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"])'
const FIELD = `${TEXT_INPUTS}, textarea, [contenteditable="true"]`

/**
 * The on-screen keyboard makes the app's page lower, which can leave the field that is typed in
 * out of sight. Scrolls it back into view. Returns the function that stops this.
 */
export function keepFieldInView(win: Window = window): () => void {
  let height = win.innerHeight
  function resized(): void {
    const lower = win.innerHeight < height
    height = win.innerHeight
    const field = win.document.activeElement
    if (!lower || !(field instanceof HTMLElement) || !field.matches(FIELD)) return
    // After the layout of the new size.
    win.requestAnimationFrame(() => field.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
  }
  win.addEventListener('resize', resized)
  return () => win.removeEventListener('resize', resized)
}
