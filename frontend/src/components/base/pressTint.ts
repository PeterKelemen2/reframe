const CONTROLS = [
  'button',
  'a[href]',
  'summary',
  '.p-select',
  '.p-multiselect',
  '.p-datatable-sortable-column',
  '[role="treeitem"]',
  '[role="option"]',
  '[role^="menuitem"]',
  '.p-checkbox',
  '.p-radiobutton',
  '.p-toggleswitch',
].join()
/** The part of a control that is drawn, where that is less than its touch target. */
const DRAWN = '.p-checkbox-box, .p-radiobutton-box, .p-toggleswitch-slider'

/** When the tint is full, starts to fade and is gone, in ms after the touch. */
const FULL = 90
const FADE = 170
const GONE = 420
/** The tint of a finger that turned out to scroll the page. */
const DROP = 100

function controlAt(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null
  const control = target.closest<HTMLElement>(CONTROLS)
  if (control === null || control.matches(':disabled, [aria-disabled="true"], .p-disabled'))
    return null
  const drawn = control.querySelector<HTMLElement>(DRAWN)
  if (drawn !== null) return drawn
  // A field in a row is not the row.
  return target.closest('input, textarea') === null ? control : null
}

/** Lays the tint over `control`, clear; the function takes it away. */
function lay(control: HTMLElement): { tint: HTMLElement; remove: () => void } {
  const tint = document.createElement('span')
  tint.className = 'rf-press'
  tint.setAttribute('aria-hidden', 'true')
  // An attribute, not a class: Vue would take a class away when it draws the control anew.
  control.setAttribute('data-pressed', '')
  control.append(tint)
  const remove = () => {
    tint.remove()
    if (control.querySelector(':scope > .rf-press') === null)
      control.removeAttribute('data-pressed')
  }
  return { tint, remove }
}

/** Draws the tint over `control` and returns its animation. */
function draw(control: HTMLElement): Animation {
  const offsets = { full: FULL / GONE, fade: FADE / GONE }
  if (getComputedStyle(control).display === 'inline' && control.getClientRects().length > 1) {
    // A link over two lines has no box to lay a tint on.
    const tint = 'var(--rf-press)'
    return control.animate(
      [
        { backgroundColor: 'transparent', easing: 'ease-out' },
        { backgroundColor: tint, offset: offsets.full },
        { backgroundColor: tint, offset: offsets.fade, easing: 'ease-in-out' },
        { backgroundColor: 'transparent' },
      ],
      GONE,
    )
  }
  const { tint, remove } = lay(control)
  const animation = tint.animate(
    [
      { opacity: 0, easing: 'ease-out' },
      { opacity: 1, offset: offsets.full },
      { opacity: 1, offset: offsets.fade, easing: 'ease-in-out' },
      { opacity: 0 },
    ],
    GONE,
  )
  animation.addEventListener('finish', remove)
  animation.addEventListener('cancel', remove)
  return animation
}

/**
 * Tints what a finger presses, in place of the browser's flash. `:active` is not enough for it:
 * the browser sets it after the finger has left, and keeps it while the page draws what the tap
 * opened. The whole tint is planned at the touch, so it fades on time while the page is busy; only
 * a finger that stays down holds it. Where the user wants less motion, the tint is there while the
 * finger is, without a fade. Returns the function that removes it.
 */
export function installPressTint(view: Window = window): () => void {
  const press = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' || !event.isPrimary) return
    const control = controlAt(event.target)
    if (control === null) return
    const over = new AbortController()
    const options = { capture: true, signal: over.signal }
    if (view.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const { tint, remove } = lay(control)
      tint.style.opacity = '1'
      const drop = (up: PointerEvent) => {
        if (up.pointerId !== event.pointerId) return
        over.abort()
        remove()
      }
      view.addEventListener('pointerup', drop, options)
      view.addEventListener('pointercancel', drop, options)
      return
    }
    const tint = draw(control)
    const hold = view.setTimeout(() => {
      tint.pause()
      tint.currentTime = FADE
    }, FADE)
    const end = () => {
      view.clearTimeout(hold)
      over.abort()
    }
    view.addEventListener(
      'pointerup',
      (up) => {
        if (up.pointerId !== event.pointerId) return
        end()
        if (tint.playState === 'paused') tint.play()
      },
      options,
    )
    view.addEventListener(
      'pointercancel',
      (lost) => {
        if (lost.pointerId !== event.pointerId) return
        end()
        const at = Number(tint.currentTime ?? 0)
        // Not yet full, it goes back the way it came.
        if (at < FULL) tint.reverse()
        else {
          tint.updatePlaybackRate(Math.max(1, (GONE - at) / DROP))
          tint.play()
        }
      },
      options,
    )
  }
  view.addEventListener('pointerdown', press, { capture: true, passive: true })
  return () => view.removeEventListener('pointerdown', press, { capture: true })
}
