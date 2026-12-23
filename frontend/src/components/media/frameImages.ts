import { onScopeDispose, readonly, ref, shallowRef, watch } from 'vue'

import type { FrameLink } from '@/api/types'

/** The pixels of the kept images together: about 14 frames in 4K, or 58 in 1080p. */
const KEPT_PIXELS = 120_000_000

interface Kept {
  url: string
  /** Held, so that the browser keeps the file and shows the same address again at once. */
  image: HTMLImageElement
}

/** The images that are loaded, by the frame's key, the last used one last. */
const kept = new Map<string, Kept>()

const canDecode = (): boolean => typeof HTMLImageElement.prototype.decode === 'function'

/** `frame` with the address under which its image is loaded; `null` when it is not. */
function keptFrame(frame: FrameLink): FrameLink | null {
  if (!canDecode()) return frame
  const found = kept.get(frame.key)
  if (found === undefined) return null
  kept.delete(frame.key)
  kept.set(frame.key, found)
  // Each answer signs a new address for the same picture.
  return { ...frame, url: found.url }
}

function keep(key: string, own: Kept): void {
  kept.set(key, own)
  let pixels = 0
  for (const [other, { image }] of [...kept].toReversed()) {
    pixels += image.naturalWidth * image.naturalHeight
    if (pixels > KEPT_PIXELS && other !== key) kept.delete(other)
  }
}

async function load(frame: FrameLink): Promise<FrameLink> {
  const found = keptFrame(frame)
  if (found !== null) return found
  const image = new Image()
  image.src = frame.url
  await image.decode()
  keep(frame.key, { url: frame.url, image })
  return frame
}

/** The image of `frame` did not load, or is not to be used again. */
export function forgetFrame(frame: FrameLink): void {
  kept.delete(frame.key)
}

/** The frames of one picture, in the order `T` names them. */
export interface Picture {
  frames: FrameLink[]
}

/**
 * The picture to show for `wanted`: the last one whose images were all loaded and decoded, so that
 * none is seen while it loads. `failed` gets the first frame whose image did not load.
 */
export function useSettledPicture<T extends Picture>(
  wanted: () => T | null,
  failed: (frame: FrameLink) => void,
) {
  const shown = shallowRef<T | null>(null)
  const settled = ref(false)
  let turn = 0

  function show(picture: T, frames: FrameLink[]): void {
    shown.value = { ...picture, frames }
    settled.value = true
  }

  async function loadAll(picture: T): Promise<void> {
    turn += 1
    const own = turn
    const results = await Promise.allSettled(picture.frames.map(load))
    if (own !== turn) return
    const bad = results.findIndex((result) => result.status === 'rejected')
    if (bad !== -1) failed(picture.frames[bad]!)
    else
      show(
        picture,
        results.map((result) => (result as { value: FrameLink }).value),
      )
  }

  watch(
    wanted,
    (picture) => {
      const ready = picture?.frames.map(keptFrame) ?? [null]
      if (picture !== null && ready.every((frame) => frame !== null)) {
        turn += 1
        show(picture, ready)
        return
      }
      settled.value = false
      if (picture !== null) void loadAll(picture)
      else turn += 1
    },
    { immediate: true },
  )
  onScopeDispose(() => (turn += 1))

  /** Shows nothing until the next picture is ready (another file). */
  function clear(): void {
    shown.value = null
  }

  return { shown: readonly(shown) as Readonly<typeof shown>, settled: readonly(settled), clear }
}

/** Tests only. */
export function forgetFrames(): void {
  kept.clear()
}
