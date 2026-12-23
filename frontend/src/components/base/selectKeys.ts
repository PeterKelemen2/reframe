import Select from 'primevue/select'

type KeyHandler = (this: unknown, event: KeyboardEvent) => void

/**
 * Gives a Select its keys on Android too. PrimeVue cancels every key there but Enter and
 * Backspace, so Tab could not leave a Select and the arrows could not open it. Call it before
 * the first Select is created; returns the function that removes it.
 */
export function installSelectKeys(): () => void {
  const methods = (Select as unknown as { methods: { onKeyDown: KeyHandler } }).methods
  const { onKeyDown } = methods
  methods.onKeyDown = function (event) {
    // An on-screen keyboard sends keys without a code: PrimeVue's branch is for those.
    if (event.code === '') {
      onKeyDown.call(this, event)
      return
    }
    // PrimeVue reads the user agent on each key: an own property hides it for this call only.
    Object.defineProperty(navigator, 'userAgent', { value: '', configurable: true })
    try {
      onKeyDown.call(this, event)
    } finally {
      Reflect.deleteProperty(navigator, 'userAgent')
    }
  }
  return () => {
    methods.onKeyDown = onKeyDown
  }
}
