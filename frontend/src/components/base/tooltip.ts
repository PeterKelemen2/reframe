import Tooltip, { type TooltipOptions } from 'primevue/tooltip'
import type { ObjectDirective } from 'vue'

type Value = string | TooltipOptions | null | undefined

interface Host {
  el: HTMLElement
  value: Value
  /** The last pointer over the host was a finger: the mouse events after it are the browser's. */
  finger: boolean
  /** The `mouseenter` on its way is ours. */
  opening: boolean
  /** The tap was answered on its release: a click after it is the same tap. */
  answered: boolean
  listeners: AbortController
}

/** What a tap runs or changes. */
const CONTROL = [
  'a[href]',
  'button',
  'input',
  'label',
  'select',
  'summary',
  'textarea',
  ...['button', 'link', 'menuitem', 'option', 'radio', 'slider', 'switch', 'tab', 'treeitem'].map(
    (role) => `[role="${role}"]`,
  ),
].join(', ')

const hosts = new WeakMap<HTMLElement, Host>()
/** The tooltip that a tap opened, and what ends when it closes. */
let open: { host: Host; end: AbortController } | null = null

function textOf(value: Value): string {
  if (typeof value === 'string') return value
  return !value || value.disabled ? '' : (value.value ?? '')
}

function controlAt(event: Event): Element | null {
  const found = event.target instanceof Element ? event.target.closest(CONTROL) : null
  return found instanceof HTMLLabelElement ? (found.control ?? found) : found
}

/** Speaks the tooltip: it is at the end of the page, where a screen reader does not look. */
function announce(host: Host, signal: AbortSignal): void {
  const region = document.createElement('div')
  region.className = 'rf-sr-only'
  region.setAttribute('role', 'status')
  // A screen reader reads nothing outside a modal dialog. Not as the dialog's own child: PrimeVue's
  // focus trap answers a change of those.
  const parent = host.el.closest('[aria-modal="true"] > *') ?? document.body
  parent.append(region)
  // Only a change of a region that is there already is spoken.
  const timer = setTimeout(() => {
    region.textContent = textOf(host.value)
  }, 100)
  signal.addEventListener('abort', () => {
    clearTimeout(timer)
    region.remove()
  })
}

function close(): void {
  if (open === null) return
  const { host, end } = open
  open = null
  end.abort()
  host.el.dispatchEvent(new MouseEvent('mouseleave'))
}

function show(host: Host): void {
  close()
  const end = new AbortController()
  open = { host, end }
  const { signal } = end
  const outside = (event: Event) => {
    if (!(event.target instanceof Node && host.el.contains(event.target))) close()
  }
  window.addEventListener('pointerdown', outside, { capture: true, signal })
  window.addEventListener(
    'scroll',
    (event) => {
      if (event.target instanceof Node && event.target.contains(host.el)) close()
    },
    { capture: true, passive: true, signal },
  )
  window.addEventListener('resize', close, { signal })
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape') return
      // The dialog around it stays open.
      event.stopPropagation()
      close()
    },
    { capture: true, signal },
  )
  // PrimeVue closes the tooltip on the click that is going on.
  const timer = setTimeout(() => {
    host.opening = true
    host.el.dispatchEvent(new MouseEvent('mouseenter'))
    host.opening = false
  })
  signal.addEventListener('abort', () => clearTimeout(timer))
  announce(host, signal)
}

function toggle(host: Host): void {
  if (open?.host === host) close()
  else if (textOf(host.value).trim() !== '') show(host)
}

function listen(el: HTMLElement, value: Value, touchOnly: boolean): Host {
  const listeners = new AbortController()
  const host: Host = { el, value, finger: false, opening: false, answered: false, listeners }
  const { signal } = listeners

  const seen = (event: PointerEvent) => {
    host.finger = event.pointerType === 'touch'
    host.answered = false
  }
  el.addEventListener('pointerenter', seen, { signal })
  el.addEventListener('pointerdown', seen, { signal })
  // Before PrimeVue's own listener, which would show the tooltip of each button that is tapped.
  el.addEventListener(
    'mouseenter',
    (event) => {
      if (event.target === el && !host.opening && (host.finger || touchOnly)) {
        event.stopImmediatePropagation()
      }
    },
    { capture: true, signal },
  )
  // A disabled control gets no click.
  el.addEventListener(
    'pointerup',
    (event) => {
      if (event.pointerType !== 'touch' || controlAt(event)?.matches(':disabled') !== true) return
      host.answered = true
      toggle(host)
    },
    { signal },
  )
  // First of the click's listeners: the control's own can make it busy, and so disabled.
  el.addEventListener(
    'click',
    (event) => {
      // WebKit calls the click of a finger a mouse's. One without a pointer is a screen reader's.
      const { pointerType = 'mouse' } = event as Partial<PointerEvent>
      if (host.answered || (pointerType === 'mouse' && !host.finger)) return
      const control = controlAt(event)
      const disabled = control?.matches(':disabled, [aria-disabled="true"]')
      if (control === null || disabled) toggle(host)
    },
    { capture: true, signal },
  )
  return host
}

/**
 * PrimeVue's `v-tooltip`, whose content a finger can reach too. A tap on text, on an icon or on a
 * disabled control shows it, and a second tap, a tap elsewhere, Escape or a scroll closes it. A tap
 * on a control that works, or on something inside one, runs the control and shows no tooltip.
 * With a mouse it is PrimeVue's own; the modifier `touch` leaves the mouse to a `title`.
 */
export const vTooltip: ObjectDirective<HTMLElement, Value> = {
  ...Tooltip,
  beforeMount(el, binding, ...rest) {
    hosts.set(el, listen(el, binding.value, 'touch' in binding.modifiers))
    Tooltip.beforeMount?.(el, binding, ...rest)
  },
  updated(el, binding, ...rest) {
    const host = hosts.get(el)
    if (host !== undefined) {
      const same = textOf(host.value) === textOf(binding.value)
      host.value = binding.value
      if (open?.host === host) {
        // PrimeVue closes the tooltip on each render, also when a progress value next to it moved.
        if (same) return
        close()
      }
    }
    Tooltip.updated?.(el, binding, ...rest)
  },
  unmounted(el, ...rest) {
    const host = hosts.get(el)
    if (open?.host === host) close()
    host?.listeners.abort()
    Tooltip.unmounted?.(el, ...rest)
  },
}
