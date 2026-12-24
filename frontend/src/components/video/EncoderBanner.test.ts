import { flushPromises } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { deferred } from '@/api/testing/fakes'
import type { Fix, JsonPatchOp, SystemInfo, ValidationIssue } from '@/api/types'
import { toolBuilds } from '@/components/settings/testing'
import { mountShell } from '@/components/shell/testing'
import { sampleJob, samplePreset } from '@/editor/testing/samples'
import { useValidationStore } from '@/stores/validation'

import EncoderBanner from './EncoderBanner.vue'
import { openJob, setUpVideo } from './testing'

const mounted: { unmount(): void }[] = []

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount()
  document.body.replaceChildren()
})

const FIX: Fix = {
  label: 'Use hevc_amf (closest match; quality CQ 22 → CQ 20, approximate)',
  target: 'job',
  patch: [
    { op: 'replace', path: '/video/encoder', value: 'hevc_amf' },
    { op: 'replace', path: '/video/rate_control/value', value: 20 },
    { op: 'replace', path: '/video/preset', value: null },
  ] as JsonPatchOp[],
}

function unavailable(fixes: Fix[] = [FIX]): ValidationIssue {
  return {
    severity: 'error',
    code: 'encoder.unavailable',
    path: 'video.encoder',
    message: 'hevc_nvenc (NVIDIA NVENC H.265) is not available: NVIDIA driver not found.',
    fixes,
  }
}

/** The sample job with `hevc_nvenc`; `fromPreset`: the preset has it too. */
async function mountBanner(options: { fromPreset?: boolean; issues?: ValidationIssue[] } = {}) {
  const job = sampleJob()
  job.video!.encoder = 'hevc_nvenc'
  const setup = setUpVideo({ job })
  if (options.fromPreset) {
    const preset = samplePreset()
    preset.video!.encoder = 'hevc_nvenc'
    preset.name = 'H.265 NVENC 1080p'
    setup.server.on(`GET /api/presets/${job.preset_id}`, preset)
  }
  await openJob()
  useValidationStore().issues = options.issues ?? [unavailable()]
  const { wrapper, router } = await mountShell(EncoderBanner, { pinia: setup.pinia })
  mounted.push(wrapper)
  return { ...setup, wrapper, router }
}

describe('the missing-encoder banner', () => {
  it('offers another FFmpeg when the build needs newer system software, and opens Settings → Tools', async () => {
    const { wrapper, system, router } = await mountBanner()
    expect(wrapper.find('.encoder-banner__other-ffmpeg').exists()).toBe(false)
    const encoders = { ...system.capabilities!.encoders }
    encoders.hevc_nvenc = {
      ...encoders.hevc_nvenc!,
      state: 'unavailable',
      reason: 'NVIDIA driver too old: NVENC needs driver 610.00 or newer',
      build_mismatch: true,
    }
    system.capabilities = { ...system.capabilities!, encoders }
    await flushPromises()
    const other = wrapper.find('.encoder-banner__other-ffmpeg')
    expect(other.text()).toBe('Use another FFmpeg…')
    await other.trigger('click')
    // The Settings view is imported on first use: seconds on a busy machine, not one.
    await vi.waitFor(() => expect(router.currentRoute.value.name).toBe('settings'), {
      timeout: 10_000,
    })
    expect(router.currentRoute.value.hash).toBe('#tools')
  })

  it('names the builds that NVENC was tried with when the driver is too old', async () => {
    const { wrapper, system } = await mountBanner()
    const encoders = { ...system.capabilities!.encoders }
    encoders.hevc_nvenc = {
      ...encoders.hevc_nvenc!,
      state: 'unavailable',
      build_mismatch: true,
      build_mismatch_cause: 'driver',
    }
    system.capabilities = { ...system.capabilities!, encoders }
    system.info = { tools: { ffmpeg: { release_series: '9.1' } } } as SystemInfo
    system.builds = toolBuilds({
      nvenc_tested: [{ id: 'n7.1.5-12-g1fdbca85aa-20260731', branch: '7.1', driver: '566.36' }],
    })
    await flushPromises()
    expect(wrapper.find('.encoder-banner [data-nvenc-build]').text()).toBe(
      'FFmpeg 7.1 (n7.1.5-12-g1fdbca85aa-20260731) worked with driver 566.36',
    )
  })

  it("names the preset, the encoder and the detection's reason", async () => {
    const { wrapper } = await mountBanner({ fromPreset: true })
    expect(wrapper.find('.encoder-banner__message').text()).toBe(
      'Preset H.265 NVENC 1080p uses hevc_nvenc, which is not available: NVIDIA driver not found',
    )
    expect(wrapper.find('[role="alert"]').exists()).toBe(true)
  })

  it('speaks of the job once its encoder is not the preset one', async () => {
    const { wrapper } = await mountBanner()
    expect(wrapper.find('.encoder-banner__message').text()).toBe(
      'This job uses hevc_nvenc, which is not available: NVIDIA driver not found',
    )
  })

  it('shows the issue message when detection gave no reason', async () => {
    const { wrapper, system } = await mountBanner()
    const encoders = { ...system.capabilities!.encoders }
    encoders.hevc_nvenc = { ...encoders.hevc_nvenc!, reason: null }
    system.capabilities = { ...system.capabilities!, encoders }
    await flushPromises()
    expect(wrapper.find('.encoder-banner__message').text()).toBe(unavailable().message)
  })

  it('is not shown for other encoder issues', async () => {
    const untested = { ...unavailable([]), code: 'encoder.untested', severity: 'warning' as const }
    const { wrapper } = await mountBanner({ issues: [untested] })
    expect(wrapper.find('.encoder-banner').exists()).toBe(false)
  })

  it("applies the issue's fix as one undo step", async () => {
    const { wrapper, editor } = await mountBanner()
    const before = JSON.stringify(editor.job)
    const button = wrapper.find('.encoder-banner__fix')
    expect(button.text()).toBe(FIX.label)
    await button.trigger('click')
    await flushPromises()
    expect(editor.job?.video).toMatchObject({
      encoder: 'hevc_amf',
      rate_control: { value: 20 },
      preset: null,
    })
    editor.undo()
    expect(JSON.stringify(editor.job)).toBe(before)
  })

  it('asks the picker to open with Choose encoder', async () => {
    const { wrapper } = await mountBanner()
    await wrapper.find('.encoder-banner__choose').trigger('click')
    expect(wrapper.emitted('choose')).toHaveLength(1)
  })

  it('detects the encoders again with Check again, busy until it ends', async () => {
    const { wrapper, system } = await mountBanner()
    const rescan = deferred()
    system.rescanEncoders = vi.fn<() => Promise<void>>(() => rescan.promise)
    await wrapper.find('.encoder-banner__check').trigger('click')
    expect(system.rescanEncoders).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.encoder-banner__check').attributes('disabled')).toBeDefined()
    rescan.resolve()
    await flushPromises()
    expect(wrapper.find('.encoder-banner__check').attributes('disabled')).toBeUndefined()
  })
})
