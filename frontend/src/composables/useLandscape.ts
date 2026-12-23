import { useEventListener, useMediaQuery } from '@vueuse/core'
import { computed, onScopeDispose, type Ref } from 'vue'

/** Its `lock` is not in TypeScript's DOM library, nor in every browser. */
type Orientation = { lock?: (orientation: 'landscape') => Promise<void> }

/**
 * A view of the whole screen on its side, while `open`. Chrome on Android turns the screen itself,
 * which it does in full screen only. Elsewhere `turned` says that the window is still upright: the
 * view then draws itself a quarter turn clockwise.
 */
export function useLandscape(open: Ref<boolean>) {
  const upright = useMediaQuery('(orientation: portrait)')
  const turned = computed(() => open.value && upright.value)
  /** The full screen is this view's: the user's own (F11) stays. */
  let own = false

  /** In the tap that opens the view: a browser goes to full screen for no other reason. */
  async function enter(): Promise<void> {
    const root = document.documentElement
    if (root.requestFullscreen === undefined || document.fullscreenElement !== null) return
    try {
      await root.requestFullscreen({ navigationUI: 'hide' })
      own = true
      if (!open.value) {
        await leave()
        return
      }
      await (screen.orientation as Orientation).lock?.('landscape')
    } catch {
      // Refused: the view is drawn on its side instead.
    }
  }

  /** The end of the full screen turns the screen back, too. */
  async function leave(): Promise<void> {
    if (!own) return
    own = false
    if (document.fullscreenElement !== null) await document.exitFullscreen().catch(() => {})
  }

  // Android's Back ends the full screen before the page hears of it: one press closes the view.
  useEventListener(document, 'fullscreenchange', () => {
    if (document.fullscreenElement !== null || !own) return
    own = false
    open.value = false
  })
  onScopeDispose(() => void leave())

  return { turned, enter, leave }
}
