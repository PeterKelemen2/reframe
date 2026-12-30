import { expect, it } from 'vitest'

const styles = import.meta.glob<string>('../**/*.vue', {
  query: '?raw',
  import: 'default',
  eager: true,
})

it('keeps circles and pills round: each radius of one has its corner-shape beside it', () => {
  const radius = /border-radius: ?(?:50%|999px|var\(--rf-radius-pill\));\n *(.*)/g
  const next = Object.entries(styles).flatMap(([file, text]) =>
    [...text.matchAll(radius)].map((found) => [file, found[1]] as const),
  )
  expect(next.length).toBeGreaterThan(5)
  expect(next.filter(([, line]) => line !== 'corner-shape: round;')).toEqual([])
})
