import { describe, expect, it } from 'vitest'

import { toolBuilds } from './testing'
import { buildNames, fromOffer, parseBuildVersion } from './toolBuilds'

function named(...versions: [id: string, version: string][]) {
  return Object.fromEntries(
    buildNames(
      versions.map(([id, version]) => ({ id, version })),
      'en',
    ),
  )
}

describe('the names of FFmpeg builds', () => {
  it.each([
    ['n8.1.4-43-gfc652537fd-20261223', { release: '8.1.4', date: '2026-12-23' }],
    ['n9.1-20261130', { release: '9.1', date: '2026-11-30' }],
    ['9.1-essentials_build-www.gyan.dev', null],
    ['N-118001-gabcdef-20261130', null],
  ])('reads the release and the day of %s', (version, parsed) => {
    expect(parseBuildVersion(version)).toEqual(parsed)
  })

  it('is the release alone when no other build has it', () => {
    const id = 'n8.1.4-43-gfc652537fd-20261223'
    expect(named([id, id], ['file-0123456789ab', '8.1.3-Jellyfin'])).toEqual({
      [id]: '8.1.4',
      'file-0123456789ab': '8.1.3-Jellyfin',
    })
  })

  it('has the day where two builds are of one release, and the id where that is the same', () => {
    const [old, recent, file] = [
      'n9.1-7-gb19b76de55-20261130',
      'n9.1-55-g7b14643730-20261222',
      'file-0123456789ab',
    ] as const
    expect(named([old, old], [recent, recent])).toEqual({
      [old]: '9.1 (Nov 30, 2026)',
      [recent]: '9.1 (Dec 22, 2026)',
    })
    expect(named([recent, recent], [file, recent])).toEqual({
      [recent]: recent,
      [file]: `${recent} (${file})`,
    })
  })
})

describe('an offered build', () => {
  it('leaves out a note that its summary has already', () => {
    const offer = toolBuilds().builds![0]!
    const notes = [
      { text: 'NVIDIA NVENC needs driver 610 or newer.', nvenc_tested_driver: null },
      { text: 'A part can stall.', nvenc_tested_driver: null },
    ]
    expect(fromOffer({ ...offer, notes }).notes.map((note) => note.text)).toEqual([
      'A part can stall.',
    ])
  })
})
