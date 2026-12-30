import { useEventListener } from '@vueuse/core'
import { nextTick, onScopeDispose, readonly, ref, type Ref } from 'vue'
import type { RouteRecordNameGeneric, Router } from 'vue-router'

/** The views that stay mounted, by their route. Settings and Activity read anew each time. */
const KEPT = new Map<RouteRecordNameGeneric, string>([
  ['workspace', 'WorkspaceView'],
  ['queue', 'QueueView'],
  ['presets', 'PresetsView'],
])

/** What a view can have open at the end of the page; the phone's navigation sheet is not of one. */
const OPEN =
  'body > :is(.p-dialog-mask, .p-popover, .p-menu-overlay, .p-contextmenu, .p-select-overlay, ' +
  '.p-multiselect-overlay, .p-tooltip), body > .p-drawer-mask:not(:has(> .nav-sheet))'

/**
 * The names of the views for `KeepAlive`: coming back to one shows it as it was, without building
 * it again. A view that is left with a dialog, a menu or a tooltip open is not kept: those are
 * outside it, and would stay over the next view. Puts back where the user had scrolled, which the
 * browser forgets of an element that leaves the document.
 */
export function useKeptViews(router: Router, keep: () => boolean): Readonly<Ref<string[]>> {
  const all = [...KEPT.values()]
  const kept = ref(all)
  /** By view, what the user scrolled in it. */
  const places = new Map<RouteRecordNameGeneric, Map<Element, readonly [number, number]>>()

  useEventListener(
    document,
    'scroll',
    ({ target }: Event) => {
      if (!(target instanceof Element)) return
      const view = router.currentRoute.value.name
      if (!KEPT.has(view)) return
      if (!places.has(view)) places.set(view, new Map())
      places.get(view)?.set(target, [target.scrollTop, target.scrollLeft])
    },
    { capture: true, passive: true },
  )

  const stops = [
    router.beforeResolve(async (to, from) => {
      if (to.name === from.name) return
      const name = KEPT.get(from.name)
      if (name === undefined) return
      if (keep() && document.querySelector(OPEN) === null) {
        const left = places.get(from.name)
        for (const element of left?.keys() ?? []) if (!element.isConnected) left?.delete(element)
        return
      }
      places.delete(from.name)
      kept.value = all.filter((other) => other !== name)
      // `KeepAlive` lets go of the view before the router replaces it.
      await nextTick()
    }),
    router.afterEach(async (to, from) => {
      if (to.name === from.name) return
      await nextTick()
      kept.value = all
      for (const [element, [top, left]] of places.get(to.name) ?? []) {
        element.scrollTop = top
        element.scrollLeft = left
      }
    }),
  ]
  onScopeDispose(() => stops.forEach((stop) => stop()))

  return readonly(kept) as Readonly<Ref<string[]>>
}
