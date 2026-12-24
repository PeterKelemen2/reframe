import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'

import { deferred } from '@/api/testing/fakes'
import type { EncoderStatus, SystemInfo } from '@/api/types'
import { toolBuilds } from '@/components/settings/testing'
import { mountShell } from '@/components/shell/testing'

import NvencBuilds from './NvencBuilds.vue'
import { setUpVideo, snapshot, withStatus } from './testing'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

const BUILDS = 'GET /api/system/tools/builds'

const TESTED = [
  { id: 'n10.0-1-gaaaaaaaaaa-20270601', branch: '10.0', driver: '700.00' },
  { id: 'n9.0.2-39-g7adfbe40dc-20261031', branch: '9.0', driver: '615.00' },
  { id: 'n7.1.5-12-g1fdbca85aa-20260731', branch: '7.1', driver: '566.36' },
]

interface Options {
  encoder?: string
  status?: Partial<EncoderStatus>
  series?: string | null
  tested?: typeof TESTED
  /** Answers the read of the builds later. */
  answer?: Promise<unknown>
}

async function mountHint(options: Options = {}) {
  const encoder = options.encoder ?? 'hevc_nvenc'
  const status = {
    state: 'unavailable' as const,
    build_mismatch: true,
    build_mismatch_cause: 'driver' as const,
    ...options.status,
  }
  const setup = setUpVideo({ caps: withStatus(snapshot(), encoder, status) })
  setup.server.on(
    BUILDS,
    () => options.answer ?? toolBuilds({ nvenc_tested: options.tested ?? TESTED }),
  )
  const series = options.series === undefined ? '9.1' : options.series
  setup.system.info = { tools: { ffmpeg: { release_series: series } } } as SystemInfo
  const { wrapper, router } = await mountShell(NvencBuilds, {
    pinia: setup.pinia,
    props: { encoder },
  })
  mounted.push(wrapper)
  await flushPromises()
  return { ...setup, wrapper, router }
}

const lines = (wrapper: Awaited<ReturnType<typeof mountHint>>['wrapper']) =>
  wrapper.findAll('[data-nvenc-build]').map((line) => line.text())

describe('the hint at the builds that NVENC was tried with', () => {
  it('names the builds of an older FFmpeg, compared as numbers, and links to the list', async () => {
    const { wrapper, server } = await mountHint()
    expect(lines(wrapper)).toEqual([
      'FFmpeg 9.0 (n9.0.2-39-g7adfbe40dc-20261031) worked with driver 615.00',
      'FFmpeg 7.1 (n7.1.5-12-g1fdbca85aa-20260731) worked with driver 566.36',
    ])
    const link = wrapper.find('a')
    expect(link.text()).toBe('Show the FFmpeg builds')
    expect(link.attributes('href')).toBe('/settings#tools-available')
    expect(server.count(BUILDS)).toBe(1)
    expect(server.count('GET /api/system/tools/releases')).toBe(0)
  })

  it('takes 9.1 as older than 10.0', async () => {
    const { wrapper } = await mountHint({
      series: '10.0',
      tested: [{ id: 'n9.1-1-gbbbbbbbbbb-20261231', branch: '9.1', driver: '620.00' }],
    })
    expect(lines(wrapper)).toHaveLength(1)
  })

  it('reads the builds once for several hints, and not when they are there', async () => {
    const answer = deferred<unknown>()
    const { server, pinia } = await mountHint({ answer: answer.promise })
    const hint = async () => {
      const { wrapper } = await mountShell(NvencBuilds, { pinia, props: { encoder: 'hevc_nvenc' } })
      mounted.push(wrapper)
      return wrapper
    }
    await hint()
    answer.resolve(toolBuilds({ nvenc_tested: TESTED }))
    await flushPromises()
    expect(lines(await hint())).toHaveLength(2)
    expect(server.count(BUILDS)).toBe(1)
  })

  it.each<[string, Options]>([
    ['a system library', { status: { build_mismatch_cause: 'system_library' } }],
    ['no build mismatch', { status: { build_mismatch: false } }],
    ['an AMF encoder', { encoder: 'hevc_amf' }],
    ['a QSV encoder', { encoder: 'hevc_qsv' }],
    ['AV1, which was not tried', { encoder: 'av1_nvenc' }],
  ])('says nothing and reads nothing for %s', async (_name, options) => {
    const { wrapper, server } = await mountHint(options)
    expect(wrapper.find('[data-field="nvenc-builds"]').exists()).toBe(false)
    expect(server.count(BUILDS)).toBe(0)
  })

  it.each<[string, Options]>([
    ['no tried build is older', { series: '7.1' }],
    ['the FFmpeg in use has no release series', { series: null }],
  ])('says nothing when %s', async (_name, options) => {
    const { wrapper } = await mountHint(options)
    expect(wrapper.find('[data-field="nvenc-builds"]').exists()).toBe(false)
  })
})
