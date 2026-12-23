import { type Ref, readonly, ref } from 'vue'

/**
 * A narrow window, and a phone on its side. Stylesheets use `:root[data-layout='phone']`, so
 * that this is the only place with the numbers. `rem` here is the browser's own font size: the
 * compact density does not move the limit.
 */
export const PHONE_QUERY = '(width < 48rem), ((width < 60rem) and (height < 30rem))'
export const LAYOUT_ATTRIBUTE = 'data-layout'

const phone = ref(false)
let initialised = false

/** Called once, by `main.ts`, before the first paint; later calls do nothing. */
export function initPhoneLayout(): void {
  if (initialised) return
  initialised = true
  const query = window.matchMedia(PHONE_QUERY)
  const apply = (): void => {
    phone.value = query.matches
    document.documentElement.setAttribute(LAYOUT_ATTRIBUTE, query.matches ? 'phone' : 'desktop')
  }
  query.addEventListener('change', apply)
  apply()
}

/** Whether the window has the phone layout; it changes when a phone is turned. */
export function usePhoneLayout(): Readonly<Ref<boolean>> {
  return readonly(phone)
}

/** Tests only: jsdom has no layout to match a media query against. */
export function setPhoneLayout(value: boolean): void {
  phone.value = value
  document.documentElement.setAttribute(LAYOUT_ATTRIBUTE, value ? 'phone' : 'desktop')
}
