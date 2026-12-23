import { ref } from 'vue'

const DURATION_MS = 220
const EASING = 'cubic-bezier(0.2, 0, 0, 1)'

/** The folds under way: a second one of an element takes the first one's place. */
const running = new Map<Element, { animations: Animation[]; finished: Promise<void> }>()

type Frames = [folded: Keyframe, natural: Keyframe]

function framesOf(element: HTMLElement): Frames {
  const style = getComputedStyle(element)
  const { height, paddingTop, paddingBottom, marginTop } = style
  // The row gap that the element has in its parent goes with it, or what is below jumps at the end.
  const parent = element.parentElement
  const gap = parent === null ? 0 : Number.parseFloat(getComputedStyle(parent).rowGap) || 0
  const common = { minHeight: '0px', overflow: 'clip' }
  return [
    {
      ...common,
      height: '0px',
      paddingTop: '0px',
      paddingBottom: '0px',
      marginTop: `${(Number.parseFloat(marginTop) || 0) - gap}px`,
      opacity: 0,
    },
    { ...common, height, paddingTop, paddingBottom, marginTop, opacity: 1 },
  ]
}

/** A table row is never lower than its cells' content: that folds, with the cells' padding. */
function partsOf(element: HTMLElement): [HTMLElement, Frames][] {
  if (!(element instanceof HTMLTableRowElement)) return [[element, framesOf(element)]]
  const parts: [HTMLElement, Frames][] = []
  for (const cell of element.cells) {
    const { paddingTop, paddingBottom } = getComputedStyle(cell)
    const folded = { paddingTop: '0px', paddingBottom: '0px' }
    parts.push([cell, [folded, { paddingTop, paddingBottom }]])
    for (const child of cell.children) {
      if (child instanceof HTMLElement) parts.push([child, framesOf(child)])
    }
  }
  return parts
}

function moves(element: Element): element is HTMLElement {
  return (
    element instanceof HTMLElement &&
    typeof element.animate === 'function' &&
    element.offsetHeight > 0 &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== true
  )
}

function run(element: Element, opening: boolean, done: () => void): void {
  cancelFold(element)
  if (!moves(element)) {
    done()
    return
  }
  const animations = partsOf(element).map(([part, [folded, natural]]) =>
    part.animate(opening ? [folded, natural] : [natural, folded], {
      duration: DURATION_MS,
      easing: EASING,
    }),
  )
  const [first] = animations
  const finished = new Promise<void>((resolve) => {
    first?.addEventListener('finish', () => {
      running.delete(element)
      done()
      resolve()
    })
    first?.addEventListener('cancel', () => resolve())
  })
  running.set(element, { animations, finished })
}

/** The hooks of a `<Transition :css="false">` whose element folds open and shut. */
export function unfold(element: Element, done: () => void): void {
  run(element, true, done)
}

export function fold(element: Element, done: () => void): void {
  run(element, false, done)
}

export function cancelFold(element: Element): void {
  const own = running.get(element)
  running.delete(element)
  for (const animation of own?.animations ?? []) animation.cancel()
}

/** Resolves when no fold around `node` moves it any more. */
export async function foldsAround(node: Element): Promise<void> {
  const around = [...running].filter(([element]) => element.contains(node))
  await Promise.all(around.map(([, own]) => own.finished))
}

/**
 * Folds the rows under a heading of a flat list, where no element holds them all. `folding` is the
 * heading whose rows are on their way out: it already counts as shut.
 */
export function useRowFold(rowsOf: (heading: string) => HTMLElement[]) {
  const folding = ref<string | null>(null)
  let finish: (() => void) | null = null

  /** Folds the rows, then calls `remove`; at once where nothing moves. */
  function shut(heading: string, remove: () => void): void {
    finish?.()
    const rows = rowsOf(heading).filter(moves)
    if (rows.length === 0) {
      remove()
      return
    }
    folding.value = heading
    finish = () => {
      finish = null
      folding.value = null
      remove()
    }
    const own = finish
    let left = rows.length
    for (const row of rows) {
      fold(row, () => {
        left -= 1
        if (left === 0 && finish === own) own()
      })
    }
  }

  /** Unfolds the rows, which are in the page again. */
  function open(heading: string): void {
    for (const row of rowsOf(heading)) unfold(row, () => {})
  }

  return { folding, shut, open }
}
