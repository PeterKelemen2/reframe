import { text } from '@/api/text'
import { platform } from '@/platform'
import { useToastStore } from '@/stores/toasts'

/** Downloads `blob` as `name`, or saves it through the app; a save that failed is a toast. */
export async function saveFile(blob: Blob, name: string): Promise<void> {
  const outcome = await platform.saveFile(blob, name)
  if (outcome !== 'busy' && outcome !== 'failed') return
  useToastStore().push({
    severity: 'error',
    summary: text(`shell.save.${outcome}`, { name }),
    life: 10_000,
  })
}
