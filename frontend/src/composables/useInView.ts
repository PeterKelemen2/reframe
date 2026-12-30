import { onActivated, onDeactivated, readonly, ref, type Ref } from 'vue'

/**
 * Whether the component's view is on screen: one that is kept alive stays mounted under another
 * view, out of the document. `returned` is called each time it comes back.
 */
export function useInView(returned?: () => void): Readonly<Ref<boolean>> {
  const inView = ref(true)
  onActivated(() => {
    // Vue calls it for the first showing too.
    if (inView.value) return
    inView.value = true
    returned?.()
  })
  onDeactivated(() => (inView.value = false))
  return readonly(inView)
}
