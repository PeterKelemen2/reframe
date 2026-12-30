import type { SaveOutcome } from '../types'
import type { Bridge } from './bridge'

/** Bytes of one chunk: 256,000 characters of base64. The app holds one at a time. */
export const CHUNK_BYTES = 192_000
/** The user chooses a place on Android's *Save* screen. */
export const CHOOSE_TIMEOUT = 30 * 60_000
export const WRITE_TIMEOUT = 30_000

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  // In pieces: a call takes only so many arguments.
  for (let at = 0; at < bytes.length; at += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  }
  return btoa(binary)
}

export async function save(bridge: Bridge, blob: Blob, name: string): Promise<SaveOutcome> {
  // Android's picker takes a type without parameters.
  const mime = blob.type.split(';')[0]!.trim() || 'application/octet-stream'
  const start = await bridge.request('saveStart', { name, mime, size: blob.size }, CHOOSE_TIMEOUT)
  if (!start.ok) {
    return start.error === 'cancelled' || start.error === 'busy' ? start.error : 'failed'
  }
  const { file } = start
  if (typeof file !== 'number') return 'failed'
  for (let at = 0; at < blob.size; at += CHUNK_BYTES) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- the next one only after the answer
    const data = await base64(blob.slice(at, at + CHUNK_BYTES))
    // oxlint-disable-next-line eslint/no-await-in-loop -- the next one only after the answer
    const written = await bridge.request('saveChunk', { file, data }, WRITE_TIMEOUT)
    if (!written.ok) return 'failed'
  }
  const end = await bridge.request('saveEnd', { file }, WRITE_TIMEOUT)
  return end.ok ? 'saved' : 'failed'
}
