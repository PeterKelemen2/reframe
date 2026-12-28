/** The Android app's side of the platform, for a page that it shows. */
import { watch } from 'vue'

import type { AppFeature, AppShell, SaveOutcome } from '../types'
import { createBridge, type NativeBridge } from './bridge'
import { keepFieldInView } from './keyboard'
import { createPush, REQUEST_TIMEOUT } from './push'
import { save } from './save'

/** The bridge that the app puts on `window`; `null` in a browser. */
export function nativeBridge(): NativeBridge | null {
  // Not `window`: the stores also load in Node, in the tests against a real server.
  const found = (globalThis as { reframeAndroid?: NativeBridge }).reframeAndroid
  return typeof found?.postMessage === 'function' ? found : null
}

export interface AndroidApp extends AppShell {
  save(blob: Blob, name: string): Promise<SaveOutcome>
}

export function createAndroidApp(native: NativeBridge): AndroidApp {
  const bridge = createBridge(native)
  keepFieldInView()

  function has(feature: AppFeature): boolean {
    return bridge.features.value.has(feature)
  }

  let overlayOpen = false
  /** What the app was last told: it takes a new page to have none open. */
  let reported = false
  function reportOverlay(): void {
    if (!has('back') || overlayOpen === reported) return
    reported = overlayOpen
    bridge.notify('overlay', { open: overlayOpen })
  }
  // An overlay can be open when the answer to `hello` comes.
  watch(bridge.features, reportOverlay, { flush: 'sync' })

  return {
    has,

    async switchServer() {
      if (!has('servers')) return false
      return (await bridge.request('switchServer', {}, REQUEST_TIMEOUT)).ok
    },

    setDark(dark) {
      if (has('theme')) bridge.notify('theme', { dark })
    },

    setOverlayOpen(open) {
      overlayOpen = open
      reportOverlay()
    },

    onBack(close) {
      return bridge.on('back', () => {
        let handled = false
        try {
          handled = close()
        } finally {
          bridge.notify('backDone', { handled })
        }
      })
    },

    onOpen(cb) {
      return bridge.on('open', ({ path }) => {
        if (typeof path === 'string') cb(path)
      })
    },

    onPushChanged(cb) {
      return bridge.on('pushChanged', () => cb())
    },

    push: createPush(bridge),

    save: (blob, name) => save(bridge, blob, name),
  }
}
