import { computed, onScopeDispose, watch } from 'vue'

import { useEditorStore } from '@/stores/editor'
import { useQueueStore } from '@/stores/queue'

import { isQueued } from './inQueue'

/**
 * On a touch screen the browser asks before the page goes (Back, a reload, a closed tab) while
 * the editor has edits that neither a group nor the queue has. Without them nothing listens, so
 * that the browser can keep the page for a later Back.
 */
export function useUnsavedEdits(): void {
  const editor = useEditorStore()
  const queue = useQueueStore()

  const edited = computed(() => editor.jobChanged || editor.editing || editor.groupChanged)

  function lost(): boolean {
    if (editor.groupChanged || editor.editing) return true
    const { job } = editor
    if (!editor.jobChanged || job === null) return false
    return editor.lastMerged !== job && !isQueued(job, queue.jobs)
  }

  function ask(event: BeforeUnloadEvent): void {
    if (window.matchMedia('(pointer: coarse)').matches && lost()) event.preventDefault()
  }

  watch(
    edited,
    (now) => {
      if (now) window.addEventListener('beforeunload', ask)
      else window.removeEventListener('beforeunload', ask)
    },
    { immediate: true },
  )
  onScopeDispose(() => window.removeEventListener('beforeunload', ask))
}
