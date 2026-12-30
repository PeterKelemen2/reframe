<script setup lang="ts">
import { ChevronRight } from '@lucide/vue'
import { useElementSize, useLocalStorage, useResizeObserver } from '@vueuse/core'
import { computed, nextTick, ref, useId, useTemplateRef, watch, watchPostEffect } from 'vue'
import { useI18n } from 'vue-i18n'

import { listText } from '@/api/text'
import Fold from '@/components/base/Fold.vue'
import { useLanguageColor } from '@/components/base/languageColor'
import LanguageChip from '@/components/base/LanguageChip.vue'
import { vTooltip } from '@/components/base/tooltip'
import { rangeSpan } from '@/components/range/range'
import { useRange } from '@/components/range/useRange'
import { useJobSource } from '@/components/summary/useJobSource'
import { boxOf, pointerOn, shareOf } from '@/components/media/turned'
import { useEditorStore } from '@/stores/editor'
import { usePreviewStore } from '@/stores/preview'
import { useSystemStore } from '@/stores/system'
import { tabForPath, useUiStore } from '@/stores/ui'

import {
  buildLanes,
  chapterSegments,
  clockText,
  type Lane,
  type LaneRole,
  overlaps,
  percentAt,
  ticks,
  tickStep,
} from './programme'
import { useTrackGaps } from './useTrackGaps'

/**
 * `docked`: at the top of the editor column, where the preview is collapsed. It is shorter there,
 * and folds to its header row. `foldedAtFirst`: docked on a tab where it shows nothing new, it
 * stays folded until the user opens or folds it. `passive`: no editor beside it (the large
 * preview, the preview window), so a lane is a mark, not a button that shows its track.
 * `timeOnly`: the ruler and the frames, where the picture needs the height of the rest.
 */
const props = defineProps<{
  docked?: boolean
  foldedAtFirst?: boolean
  passive?: boolean
  timeOnly?: boolean
}>()

/** More lanes than this make the lanes thinner and scroll inside the strip. */
const ROOMY_LANES = 8

const { t } = useI18n()
const editor = useEditorStore()
const preview = usePreviewStore()
const system = useSystemStore()
const ui = useUiStore()
const colorOf = useLanguageColor()
const { source } = useJobSource()
const { label: rangeLabel } = useRange()
const headingId = useId()
const bodyId = `${headingId}-body`

/** The user's own choice; `null` until they fold or open the strip. */
const foldChoice = useLocalStorage<boolean | null>('reframe.workspace.stripFolded', null, {
  writeDefaults: false,
  serializer: { read: (raw) => raw === 'true', write: String },
})
const folded = computed(() => foldChoice.value ?? props.foldedAtFirst ?? false)
const open = computed(() => !props.docked || !folded.value)

const duration = computed(() => {
  const seconds = source.value?.container?.duration ?? source.value?.video?.[0]?.duration ?? null
  return seconds !== null && Number.isFinite(seconds) && seconds > 0 ? seconds : null
})
/** Shorter than a minute: times show tenths of a second. */
const fine = computed(() => duration.value !== null && duration.value < 60)
const clock = (seconds: number) => clockText(seconds, fine.value)

const lanes = computed<Lane[]>(() =>
  editor.job === null || props.timeOnly
    ? []
    : buildLanes(editor.job, source.value, {
        definitions: system.definitions,
        languages: system.languages,
        colorOf,
        passthru: t('summary.tracks.passthru'),
      }),
)
/** None in the windows without an editor. */
const trackGaps = useTrackGaps()
const gaps = computed(() => (props.passive ? new Map<string, string[]>() : trackGaps.gaps.value))
const hasGaps = computed(() => gaps.value.size > 0)

function gapText(lane: Lane): string | null {
  return gaps.value.has(lane.path) ? trackGaps.gapText(lane.path) : null
}

/** The gap in a narrow strip: `−E09`, or `−3` for more files. The lane's title says it in full. */
function gapMark(lane: Lane): string | null {
  const lacking = gaps.value.get(lane.path)
  if (lacking === undefined) return null
  return lacking.length === 1
    ? t('strip.gaps.markNamed', { file: lacking[0] })
    : t('strip.gaps.markCount', { n: lacking.length })
}

/** The legend's key to the narrow strip's gap marks, made from the first lane that has one. */
const gapKey = computed(() => {
  const lane = lanes.value.find((candidate) => gaps.value.has(candidate.path))
  return lane === undefined
    ? null
    : t('strip.legend.gaps', { mark: gapMark(lane), text: gapText(lane) })
})

const audioCount = computed(() => lanes.value.filter((lane) => lane.kind === 'audio').length)
const compact = computed(() => !props.docked && lanes.value.length > ROOMY_LANES)

const segments = computed(() => chapterSegments(editor.job, source.value, duration.value))

/** The encoded part, in seconds; the whole programme when the source does not say. */
const span = computed(() => {
  const total = duration.value
  if (total === null) return null
  const found = rangeSpan(editor.range, source.value)
  const start = Math.min(total, Math.max(0, found?.start ?? 0))
  const end = Math.min(total, Math.max(start, found?.end ?? total))
  return { start, end, whole: start <= 0 && end >= total }
})

function at(seconds: number): string {
  return `${percentAt(seconds, duration.value ?? 0)}%`
}

const track = useTemplateRef<HTMLElement>('track')
const { width: trackWidth } = useElementSize(track)

const rulerTicks = computed(() => {
  const total = duration.value
  if (total === null) return []
  const longest = clock(total).length
  // About 0.6em per mono character at the ruler's 0.6875rem, with room between two labels.
  const room = trackWidth.value > 0 ? trackWidth.value / ((longest + 3) * 7) : 6
  const step = tickStep(total, room)
  const found = ticks(total, step)
  // A long step can leave the end unlabelled: it gets a label when one fits after the last.
  const last = found.findLast((tick) => tick.major)?.seconds ?? 0
  const labelRoom = (longest + 3) * 7
  if (
    last < total &&
    trackWidth.value > 0 &&
    ((total - last) / total) * trackWidth.value >= labelRoom
  ) {
    found.push({ seconds: total, major: true })
  }
  return found.map((tick) => Object.assign(tick, { label: clockText(tick.seconds, step < 1) }))
})

/** Pixels kept clear between the playhead's time and a tick label beside it. */
const FLAG_CLEARANCE = 4

/** A chapter narrower than this many pixels shows no number. */
const NUMBER_ROOM = 18

function numbered(start: number, end: number): boolean {
  const total = duration.value
  if (total === null || trackWidth.value === 0) return true
  return ((end - start) / total) * trackWidth.value >= NUMBER_ROOM
}

/** A point (`end` left out) on an end of the range is inside it; a chapter that only touches it is not. */
function outside(start: number, end?: number): boolean {
  const range = span.value
  if (range === null) return false
  if (end === undefined) return start < range.start || start > range.end
  return end <= range.start || start >= range.end
}

const playhead = computed(() => {
  const frame = preview.current
  const total = duration.value
  if (frame === null || total === null) return null
  return { seconds: frame.timestamp, left: at(frame.timestamp) }
})

// The playhead's time sits on the ruler: the tick labels it would cover give way to it.
const flag = useTemplateRef<HTMLElement>('flag')
const covered = ref<ReadonlySet<string>>(new Set())
watchPostEffect(() => {
  const box = open.value && playhead.value !== null ? flag.value && boxOf(flag.value) : null
  void rulerTicks.value
  const labels = track.value?.querySelectorAll<HTMLElement>('[data-field="tick"]') ?? []
  covered.value = new Set(
    box === null || box.right === box.left
      ? []
      : [...labels]
          .filter((label) => overlaps(boxOf(label), box, FLAG_CLEARANCE))
          .map((label) => label.textContent ?? ''),
  )
})

const header = computed(() => {
  const parts: string[] = []
  if (duration.value !== null) {
    parts.push(t('strip.span', { start: clock(0), end: clock(duration.value) }))
  }
  if (segments.value.length > 0) parts.push(t('strip.chapters', segments.value.length))
  parts.push(t('strip.lanes', lanes.value.length))
  return parts.join(' · ')
})

const spanText = computed(() => {
  const range = span.value
  if (range === null || range.whole) return t('strip.describe.whole')
  return t('strip.describe.range', { start: clock(range.start), end: clock(range.end) })
})

// The labels are mono: a character is 0.6em wide (`--strip-char`).
const gutter = computed(() => {
  const longest = Math.max(
    4,
    preview.strip.length > 0 ? t('strip.row.frames').length : 0,
    ...lanes.value.map(
      (lane) =>
        laneLabel(lane).length +
        1 +
        lane.code.length +
        (lane.roles[0] === undefined ? 0 : 1 + roleTag(lane.roles[0]).length),
    ),
  )
  return `calc(${longest} * var(--strip-char) + 0.25rem)`
})

/** The width of the column of files without the track; none when no lane has one. */
const tail = computed(() => {
  if (!hasGaps.value) return undefined
  const longest = Math.max(...lanes.value.map((lane) => gapText(lane)?.length ?? 0))
  return `calc(${longest} * var(--strip-char-full))`
})

/** The same column in a narrow strip, where each lane has its short gap mark. */
const tailMark = computed(() => {
  if (!hasGaps.value) return undefined
  const longest = Math.max(...lanes.value.map((lane) => gapMark(lane)?.length ?? 0))
  return `calc(${longest} * var(--strip-char-full))`
})

function laneLabel(lane: Lane): string {
  return t(lane.kind === 'audio' ? 'strip.lane.audio' : 'strip.lane.subtitle', { n: lane.number })
}

/** The role's short word in the lane label. */
function roleTag(role: LaneRole): string {
  return t(`strip.role.${role}`)
}

/** The role's name as the Tracks card's badge has it. */
function roleName(lane: Lane, role: LaneRole): string {
  return role === 'description' && lane.kind === 'subtitle'
    ? t('base.role.descriptionText')
    : t(`base.role.${role}`)
}

function gapSentence(lane: Lane): string | null {
  const lacking = gaps.value.get(lane.path)
  return lacking === undefined ? null : t('strip.describe.gaps', { files: listText(lacking) })
}

function describe(lane: Lane): string {
  const extras = [
    ...lane.roles.filter((role) => role !== 'commentary').map((role) => roleName(lane, role)),
    lane.commentary ? t('strip.describe.commentary') : null,
    lane.burn ? t('strip.describe.burn') : null,
    lane.forcedOnly ? t('strip.describe.forcedOnly') : null,
  ].filter((extra): extra is string => extra !== null)
  const format = [lane.format, ...extras].filter(Boolean).join(', ')
  const text = t(lane.kind === 'audio' ? 'strip.describe.audio' : 'strip.describe.subtitle', {
    n: lane.number,
    language: lane.languageName ?? t('strip.describe.undetermined'),
    format,
    span: spanText.value,
  })
  const gap = gapSentence(lane)
  return gap === null ? text : `${text}. ${gap}`
}

/**
 * On hover: the track's name and roles, then the files without it. A title, not a tooltip: one
 * would follow the lane while the preview column scrolls under a resting pointer. The lane's
 * description says the same to a screen reader. A finger opens it where a lane is no button; a
 * button shows the track, whose row has all of it.
 */
function tip(lane: Lane): string {
  const roles = lane.roles.map((role) => roleName(lane, role)).join(', ')
  const name = lane.name ?? lane.languageName ?? t('strip.describe.undetermined')
  const head = roles === '' ? name : t('strip.tip', { name, roles })
  const gap = gapSentence(lane)
  return gap === null ? head : `${head}. ${gap}`
}

const programmeText = computed(() => {
  const total = duration.value
  const parts = [
    total === null
      ? t('strip.unknown')
      : t('strip.describe.programme', {
          start: clock(0),
          end: clock(total),
          range: rangeLabel.value,
        }),
  ]
  if (segments.value.length > 0) parts.push(t('strip.describe.chapters', segments.value.length))
  return parts.join(' ')
})

/** One legend entry per language, in lane order. */
const languages = computed(() => {
  const seen = new Map<string, string | null>()
  for (const lane of lanes.value) if (!seen.has(lane.code)) seen.set(lane.code, lane.language)
  return [...seen].map(([code, tag]) => ({ code, tag }))
})
const hasBurn = computed(() => lanes.value.some((lane) => lane.burn))
const hasSparse = computed(() => lanes.value.some((lane) => lane.forcedOnly))

// Each group is one Tab stop: the arrow keys move inside it.
const laneStop = ref(0)
watch(
  () => lanes.value.length,
  (count) => {
    if (laneStop.value >= count) laneStop.value = Math.max(0, count - 1)
  },
)
const laneButtons = useTemplateRef<HTMLElement[]>('laneButtons')

/**
 * The lane of the track the editor shows: the last track revealed, while its tab is open. It
 * keeps a tint and `aria-current`, so the link from the lane to the editor outlasts the ring.
 */
const currentLane = computed(() => {
  const shown = ui.lastRevealed
  if (props.passive || shown === null) return null
  const lane = lanes.value.find(
    (candidate) =>
      shown === candidate.path ||
      shown.startsWith(`${candidate.path}.`) ||
      shown.startsWith(`${candidate.path}[`),
  )
  return lane !== undefined && tabForPath(lane.path) === ui.activeTab ? lane.path : null
})

watch(currentLane, (path) => {
  const index = lanes.value.findIndex((lane) => lane.path === path)
  if (index >= 0) laneStop.value = index
})

// When the lanes scroll, their scroll bar narrows them: the other rows give up the same width,
// so a time is at one place in every row.
const laneList = useTemplateRef<HTMLElement>('laneList')
const scrollbar = ref(0)
useResizeObserver(laneList, () => {
  const list = laneList.value
  scrollbar.value = list === null ? 0 : list.offsetWidth - list.clientWidth
})

/** The lane kind a track tab edits. */
const TAB_LANES: Partial<Record<string, Lane['kind']>> = { audio: 'audio', subtitles: 'subtitle' }

// Docked over a track tab, the lanes scroll to that tab's tracks (on Subtitles the subtitle lanes,
// not the audio above them), then as far as the current lane needs to be in sight. The Tab stop
// goes with them: a stop on a lane scrolled out of sight would scroll the list back to it.
watch(
  [() => ui.activeTab, currentLane, () => lanes.value.length, open],
  async () => {
    if (!props.docked || !open.value) return
    await nextTick()
    const list = laneList.value
    if (list === null) return
    const offset = (path: string | undefined) => {
      const button =
        path === undefined ? null : list.querySelector<HTMLElement>(`[data-path="${path}"]`)
      if (button === null) return null
      const top = button.getBoundingClientRect().top - list.getBoundingClientRect().top
      return { top, bottom: top + button.offsetHeight }
    }
    const kind = TAB_LANES[ui.activeTab]
    const first = lanes.value.findIndex((lane) => lane.kind === kind)
    if (first >= 0 && currentLane.value === null && !list.contains(document.activeElement)) {
      laneStop.value = first
    }
    const start = offset(lanes.value[first]?.path)
    if (start !== null) list.scrollTop += start.top
    const current = offset(currentLane.value ?? undefined)
    if (current !== null && (current.top < 0 || current.bottom > list.clientHeight)) {
      list.scrollTop += current.top
    }
  },
  { immediate: true, flush: 'post' },
)

function moveLane(event: KeyboardEvent, from: number): void {
  if (props.passive) return
  const last = lanes.value.length - 1
  const to =
    event.key === 'ArrowDown'
      ? Math.min(last, from + 1)
      : event.key === 'ArrowUp'
        ? Math.max(0, from - 1)
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null
  if (to === null) return
  event.preventDefault()
  laneStop.value = to
  laneButtons.value?.[to]?.focus()
}

function pickLane(index: number): void {
  if (props.passive) return
  laneStop.value = index
  const lane = lanes.value[index]
  if (lane === undefined) return
  const reveal = () => ui.reveal(lane.path)
  // From the preview column the track's tab may fold the preview and dock the strip above the
  // editor: a view transition carries it there instead of a jump.
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true
  if (props.docked || reduced || typeof document.startViewTransition !== 'function') {
    reveal()
    return
  }
  document.startViewTransition(async () => {
    reveal()
    await nextTick()
  })
}

const frameStop = computed(() =>
  Math.min(preview.index ?? 0, Math.max(0, preview.strip.length - 1)),
)
const frameTrack = useTemplateRef<HTMLElement>('frameTrack')
const frameButtons = useTemplateRef<HTMLButtonElement[]>('frameButtons')

/** Each frame dot is a 24 px target: a narrow ruler shows every few, so no two overlap. */
const DOT_ROOM = 24

const frameEvery = computed(() => {
  const count = preview.strip.length
  if (count < 2 || trackWidth.value === 0) return 1
  return Math.max(1, Math.ceil((count * DOT_ROOM) / trackWidth.value))
})

/**
 * The shown frame always has its dot, and the dots next to it that would overlap it give way.
 * The arrow keys still step through every frame.
 */
function dotShown(index: number): boolean {
  const every = frameEvery.value
  const current = preview.index
  if (every === 1 || index === current) return true
  return index % every === 0 && (current === null || Math.abs(index - current) >= every)
}

/** Without a length the samples have no place in time: they are spaced evenly, in order. */
function dotAt(seconds: number, index: number): string {
  if (duration.value !== null) return at(seconds)
  return `${((index + 0.5) / preview.strip.length) * 100}%`
}

/** Shows the frame nearest to the pointer, also one whose dot gave way to its neighbours. */
function frameAt(event: MouseEvent): void {
  const share = frameTrack.value ? shareOf(frameTrack.value, event) : null
  const count = preview.strip.length
  if (share === null || count === 0) return
  const total = duration.value ?? count
  const wanted = share.x * total
  const away = preview.strip.map((frame, index) =>
    Math.abs((duration.value === null ? index + 0.5 : frame.timestamp) - wanted),
  )
  const nearest = away.indexOf(Math.min(...away))
  if (nearest !== preview.index) preview.select(nearest)
}

// A finger is wider than the dots, so it takes the ruler and the frames as one slider.
let scrub: { pointer: number; x: number; y: number; moving: boolean } | null = null
// The click after a finger's press says `mouse` in WebKit.
let byFinger = false

function endScrub(event: PointerEvent): void {
  if (event.pointerId === scrub?.pointer) scrub = null
}

const scrubbing = {
  pointerdown(event: PointerEvent): void {
    byFinger = event.pointerType === 'touch'
    if (!byFinger || scrub !== null) return
    const start = pointerOn(event.currentTarget as HTMLElement, event)
    scrub = { pointer: event.pointerId, ...start, moving: false }
  },
  pointermove(event: PointerEvent): void {
    if (scrub === null || event.pointerId !== scrub.pointer) return
    if (!scrub.moving) {
      // A finger that goes up or down is about to scroll the page.
      const { x, y } = pointerOn(event.currentTarget as HTMLElement, event)
      const across = Math.abs(x - scrub.x)
      if (across === 0 || across < Math.abs(y - scrub.y)) return
      scrub.moving = true
    }
    frameAt(event)
  },
  pointerup: endScrub,
  pointercancel: endScrub,
  lostpointercapture: endScrub,
  click(event: MouseEvent): void {
    const onDot = event.target instanceof Element && event.target.closest('button') !== null
    if (!onDot && byFinger) frameAt(event)
  },
}

async function moveFrame(event: KeyboardEvent, from: number): Promise<void> {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const last = preview.strip.length - 1
  const to =
    event.key === 'ArrowRight'
      ? Math.min(last, from + 1)
      : event.key === 'ArrowLeft'
        ? Math.max(0, from - 1)
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null
  if (to === null) return
  event.preventDefault()
  preview.select(to)
  await nextTick()
  frameButtons.value?.[to]?.focus()
}
</script>

<template>
  <section
    v-if="editor.job !== null"
    class="programme-strip"
    :class="{
      'programme-strip--docked': props.docked,
      'programme-strip--compact': compact,
      'programme-strip--gaps': hasGaps,
    }"
    :aria-labelledby="headingId"
    :style="{
      '--strip-gutter': gutter,
      '--strip-tail': tail,
      '--strip-tail-mark': tailMark,
      '--strip-scrollbar': `${scrollbar}px`,
      viewTransitionName: props.passive ? undefined : 'programme-strip',
    }"
    data-component="programme-strip"
    :data-docked="props.docked ? 'true' : undefined"
  >
    <header class="programme-strip__header" :class="{ 'rf-sr-only': props.timeOnly }">
      <h2 v-if="props.docked" :id="headingId" class="programme-strip__title">
        <button
          type="button"
          class="programme-strip__toggle"
          :aria-expanded="open"
          :aria-controls="bodyId"
          data-action="fold-strip"
          @click="foldChoice = !folded"
        >
          <ChevronRight class="programme-strip__chevron" :size="16" aria-hidden="true" />
          <span>{{ t('strip.title') }}</span>
        </button>
      </h2>
      <h3 v-else :id="headingId" class="programme-strip__title">{{ t('strip.title') }}</h3>
      <ul
        v-if="props.docked && lanes.length > 0"
        class="programme-strip__legend"
        :aria-label="t('strip.legend.label')"
      >
        <li v-for="language in languages" :key="language.code">
          <LanguageChip :tag="language.tag" />
        </li>
        <li class="programme-strip__key">{{ t('strip.legend.pale') }}</li>
        <li v-if="hasBurn" class="programme-strip__key">{{ t('strip.legend.outline') }}</li>
        <li v-if="hasSparse" class="programme-strip__key">{{ t('strip.legend.sparse') }}</li>
        <li v-if="gapKey !== null" class="programme-strip__key programme-strip__gap-key">
          {{ gapKey }}
        </li>
      </ul>
      <span class="programme-strip__facts rf-mono" data-field="programme-facts">{{ header }}</span>
    </header>

    <p v-if="duration === null && open" class="programme-strip__note" data-state="unknown">
      {{ t('strip.unknown') }}
    </p>

    <Fold>
      <div v-show="open" :id="bodyId" class="programme-strip__body">
        <div v-if="span !== null" class="programme-strip__backdrop" aria-hidden="true">
          <span
            class="programme-strip__range"
            data-layer="range"
            :style="{ left: at(span.start), width: `calc(${at(span.end)} - ${at(span.start)})` }"
          />
        </div>

        <div
          v-if="duration !== null"
          class="programme-strip__row programme-strip__row--ruler"
          aria-hidden="true"
        >
          <span class="programme-strip__gutter" />
          <div
            ref="track"
            class="programme-strip__track programme-strip__ruler"
            data-row="ruler"
            v-on="scrubbing"
          >
            <template v-for="tick in rulerTicks" :key="tick.seconds">
              <span
                class="programme-strip__tick"
                :class="{ 'programme-strip__tick--minor': !tick.major }"
                :style="{ left: at(tick.seconds) }"
              />
              <span
                v-if="tick.major"
                class="programme-strip__tick-label rf-mono"
                :class="{
                  'programme-strip__tick-label--start': percentAt(tick.seconds, duration) < 6,
                  'programme-strip__tick-label--end': percentAt(tick.seconds, duration) > 94,
                  'is-covered': covered.has(tick.label),
                }"
                :style="{ left: at(tick.seconds) }"
                data-field="tick"
                >{{ tick.label }}</span
              >
            </template>
            <template v-if="span !== null && !span.whole">
              <span class="programme-strip__bracket" :style="{ left: at(span.start) }" />
              <span
                class="programme-strip__bracket programme-strip__bracket--end"
                :style="{ left: at(span.end) }"
              />
            </template>
          </div>
        </div>

        <div
          v-if="duration !== null && segments.length > 0"
          class="programme-strip__row"
          aria-hidden="true"
          data-row="chapters"
        >
          <span class="programme-strip__gutter rf-mono">{{ t('strip.row.chapters') }}</span>
          <div class="programme-strip__track">
            <span
              v-for="segment in segments"
              :key="segment.number"
              class="programme-strip__chapter rf-mono"
              :class="{ 'is-outside': outside(segment.start, segment.end) }"
              :style="{
                left: at(segment.start),
                width: `calc(${at(segment.end)} - ${at(segment.start)})`,
              }"
              v-tooltip.top.touch="segment.title ?? undefined"
              :title="segment.title ?? undefined"
              data-field="chapter"
              >{{ numbered(segment.start, segment.end) ? segment.number : '' }}</span
            >
          </div>
        </div>

        <div
          v-if="preview.strip.length > 0"
          class="programme-strip__row programme-strip__row--frames"
          data-row="frames"
        >
          <span class="programme-strip__gutter rf-mono" aria-hidden="true">{{
            t('strip.row.frames')
          }}</span>
          <div
            ref="frameTrack"
            class="programme-strip__track"
            role="group"
            :aria-label="t('strip.frames')"
            v-on="scrubbing"
          >
            <button
              v-for="(frame, index) in preview.strip"
              v-show="dotShown(index)"
              ref="frameButtons"
              :key="frame.key"
              type="button"
              class="programme-strip__dot"
              :class="{
                'is-current': index === preview.index,
                'is-outside': outside(frame.timestamp),
              }"
              :style="{ left: dotAt(frame.timestamp, index) }"
              :tabindex="index === frameStop ? 0 : -1"
              :aria-label="
                t('strip.frame', {
                  n: index + 1,
                  count: preview.strip.length,
                  time: clock(frame.timestamp),
                })
              "
              :aria-current="index === preview.index ? 'true' : undefined"
              data-field="frame-dot"
              @click="preview.select(index)"
              @keydown="moveFrame($event, index)"
            />
          </div>
        </div>

        <div
          v-if="lanes.length > 0"
          ref="laneList"
          class="programme-strip__lanes"
          role="group"
          :aria-label="t('strip.lanesLabel')"
          data-row="lanes"
        >
          <component
            :is="props.passive ? 'span' : 'button'"
            v-for="(lane, index) in lanes"
            ref="laneButtons"
            :key="lane.path"
            :type="props.passive ? undefined : 'button'"
            v-tooltip.top.touch="tip(lane)"
            :title="tip(lane)"
            class="programme-strip__lane"
            :class="{
              'programme-strip__lane--first-subtitle':
                lane.kind === 'subtitle' && lane.number === 1 && audioCount > 0,
              'is-current': lane.path === currentLane,
            }"
            :aria-current="lane.path === currentLane ? 'true' : undefined"
            :tabindex="props.passive ? undefined : index === laneStop ? 0 : -1"
            :aria-describedby="props.passive ? undefined : `${headingId}-lane-${index}`"
            :data-path="lane.path"
            data-field="lane"
            @click="pickLane(index)"
            @focus="laneStop = index"
            @keydown="moveLane($event, index)"
          >
            <span class="programme-strip__gutter programme-strip__lane-label rf-mono">
              {{ laneLabel(lane) }} {{ lane.code }}
              <span v-if="lane.roles[0]" class="programme-strip__role" data-field="lane-role">{{
                roleTag(lane.roles[0])
              }}</span>
            </span>
            <span class="programme-strip__track">
              <span
                class="programme-strip__bar"
                :class="{
                  'is-pale': lane.commentary,
                  'is-burn': lane.burn,
                  'is-sparse': lane.forcedOnly,
                }"
                :style="{
                  '--lane-color': lane.color,
                  left: span === null ? '0%' : at(span.start),
                  width: span === null ? '100%' : `calc(${at(span.end)} - ${at(span.start)})`,
                }"
                data-field="bar"
              />
            </span>
            <span
              v-if="hasGaps"
              class="programme-strip__gaps rf-mono"
              :data-field="gaps.has(lane.path) ? 'lane-gaps' : undefined"
              ><span class="programme-strip__gap-text">{{ gapText(lane) }}</span
              ><span class="programme-strip__gap-mark" data-field="lane-gap-mark">{{
                gapMark(lane)
              }}</span></span
            >
          </component>
        </div>

        <div v-if="playhead !== null" class="programme-strip__front" aria-hidden="true">
          <span class="programme-strip__playhead" :style="{ left: playhead.left }" />
          <span
            ref="flag"
            class="programme-strip__time rf-mono"
            :class="{
              'is-start': percentAt(playhead.seconds, duration ?? 0) < 8,
              'is-end': percentAt(playhead.seconds, duration ?? 0) > 92,
            }"
            :style="{ left: playhead.left }"
            data-field="playhead"
            >{{ clock(playhead.seconds) }}</span
          >
        </div>
      </div>
    </Fold>

    <ul
      v-if="lanes.length > 0 && !props.docked"
      class="programme-strip__legend"
      :aria-label="t('strip.legend.label')"
    >
      <li v-for="language in languages" :key="language.code">
        <LanguageChip :tag="language.tag" />
      </li>
      <li class="programme-strip__key">{{ t('strip.legend.pale') }}</li>
      <li v-if="hasBurn" class="programme-strip__key">{{ t('strip.legend.outline') }}</li>
      <li v-if="hasSparse" class="programme-strip__key">{{ t('strip.legend.sparse') }}</li>
      <li v-if="gapKey !== null" class="programme-strip__key programme-strip__gap-key">
        {{ gapKey }}
      </li>
    </ul>

    <ul class="rf-sr-only" data-field="programme-text">
      <li>{{ programmeText }}</li>
      <li v-for="(lane, index) in lanes" :id="`${headingId}-lane-${index}`" :key="lane.path">
        {{ describe(lane) }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.programme-strip {
  --strip-gap: var(--rf-space-2);
  /* A lane is a button: never under the 24 px target size, or a finger's on a touch screen. */
  --strip-lane: max(1.5rem, 24px, var(--rf-touch-target));
  --strip-frames: max(1.5rem, var(--rf-touch-target));
  --strip-bar: 0.625rem;
  --strip-ink: var(--rf-color-text);
  --strip-ground: var(--rf-color-booth);
  --strip-label: 0.6875rem;
  --strip-char: calc(var(--strip-label) * 0.6);
  /* Some screens put each character on a whole pixel. */
  --strip-char-full: round(up, calc(var(--strip-label) * 0.6), 1px);

  container: programme-strip / inline-size;
  display: grid;
  gap: var(--rf-space-2);
  min-width: 0;
  color: var(--rf-color-text);
}

/* Above the track editor, the editor keeps the height: thin bars, at most four lanes in sight,
   and the frame dots on the ruler. */
.programme-strip--docked {
  --strip-ground: var(--rf-color-surface);
  --strip-bar: 0.375rem;

  gap: var(--rf-space-1);
}

.programme-strip--compact {
  --strip-bar: 0.375rem;
}

.programme-strip__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 var(--rf-space-3);
}

.programme-strip__title {
  margin: 0;
  font-size: var(--rf-text-subheading);
  font-weight: var(--rf-font-weight-bold);
  line-height: var(--rf-line-height-tight);
}

.programme-strip__facts {
  margin-inline-start: auto;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  text-align: end;
}

.programme-strip__note {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.programme-strip__body {
  position: relative;
  display: grid;
}

.programme-strip__row,
.programme-strip__lane {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: var(--strip-gutter) minmax(0, 1fr);
  column-gap: var(--strip-gap);
  align-items: center;
}

.programme-strip__row {
  padding-inline-end: var(--strip-scrollbar, 0px);
}

.programme-strip__gutter {
  overflow: hidden;
  color: var(--rf-color-text-muted);
  font-family: var(--rf-font-mono);
  font-size: var(--strip-label);
  white-space: nowrap;
}

.programme-strip__track {
  position: relative;
  height: 100%;
}

/* The backdrop and the playhead lie over the time column of every row. */
.programme-strip__backdrop,
.programme-strip__front {
  position: absolute;
  inset-block: 0;
  inset-inline: calc(var(--strip-gutter) + var(--strip-gap)) var(--strip-scrollbar, 0px);
  pointer-events: none;
}

.programme-strip__front {
  z-index: 2;
}

.programme-strip__range {
  position: absolute;
  inset-block: 1.5rem 0;
  background: color-mix(in srgb, var(--strip-ink) 5%, transparent);
}

.programme-strip__ruler {
  height: 1.5rem;
  border-bottom: 1px solid var(--rf-color-text-muted);
}

.programme-strip__tick {
  position: absolute;
  bottom: 0;
  width: 1px;
  height: 0.4375rem;
  background: var(--rf-color-text-muted);
  transform: translateX(-50%);
}

.programme-strip__tick--minor {
  height: 0.1875rem;
}

.programme-strip__tick-label {
  position: absolute;
  top: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--strip-label);
  line-height: 1;
  white-space: nowrap;
  transform: translateX(-50%);
}

/* Under the playhead's time; hidden, not removed, so the ruler keeps its spacing. */
.programme-strip__tick-label.is-covered {
  visibility: hidden;
}

/* The labels at the ends stay over the track, clear of the row names. */
.programme-strip__tick-label--start {
  transform: none;
}

.programme-strip__tick-label--end {
  transform: translateX(-100%);
}

/* The range's ends on the ruler: a bracket each, facing inwards. */
.programme-strip__bracket {
  position: absolute;
  bottom: -1px;
  width: 0.25rem;
  height: 0.625rem;
  border: solid var(--strip-ink);
  border-width: 0 0 2px 2px;
}

.programme-strip__bracket--end {
  border-width: 0 2px 2px 0;
  transform: translateX(-100%);
}

[data-row='chapters'] .programme-strip__track {
  height: 1.125rem;
  margin-block-start: var(--rf-space-1);
}

.programme-strip__chapter {
  position: absolute;
  inset-block: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  border-inline-end: 2px solid var(--strip-ground);
  background: var(--p-content-hover-background);
  color: var(--rf-color-text-muted);
  font-size: 0.6875rem;
}

.programme-strip__chapter:last-child {
  border-inline-end: none;
}

.is-outside {
  opacity: 0.45;
}

[data-row='frames'] .programme-strip__track {
  height: var(--strip-frames);
}

/* A finger that goes along the time moves through the frames; up and down it scrolls the page. */
.programme-strip__ruler,
[data-row='frames'] .programme-strip__track {
  touch-action: pan-y pinch-zoom;
}

[data-turned] .programme-strip__ruler,
[data-turned] [data-row='frames'] .programme-strip__track {
  touch-action: none;
}

.programme-strip__dot {
  position: absolute;
  top: 0;
  display: grid;
  place-items: center;
  width: 1.5rem;
  height: var(--strip-frames);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0.75rem;
  background: transparent;
  cursor: pointer;
  transform: translateX(-50%);
}

.programme-strip__dot::before {
  content: '';
  width: 0.3125rem;
  height: 0.3125rem;
  border-radius: 50%;
  corner-shape: round;
  background: var(--rf-color-text-muted);
}

@media (hover: hover) {
  .programme-strip__dot:hover::before {
    background: var(--strip-ink);
  }
}

.programme-strip__dot.is-current {
  z-index: 1;
}

.programme-strip__dot.is-current::before {
  width: 0.625rem;
  height: 0.625rem;
  background: var(--strip-ink);
  box-shadow: 0 0 0 2px var(--strip-ground);
}

.programme-strip__dot:focus-visible,
.programme-strip__lane:focus-visible {
  outline: 2px solid var(--p-focus-ring-color, var(--rf-color-primary));
  outline-offset: -2px;
}

.programme-strip__lanes {
  position: relative;
  z-index: 1;
  display: grid;
  max-height: var(--strip-lanes-height, calc(var(--strip-lane) * 8));
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* The lanes are as wide as the page: a finger that starts on them must scroll the page too. */
@media (pointer: coarse) {
  .programme-strip__lanes {
    overscroll-behavior: auto;
  }
}

/* The last letter of a lane's label is not cut there either. */
:root[data-layout='phone'] .programme-strip {
  --strip-char: var(--strip-char-full);
}

.programme-strip__lane {
  width: 100%;
  height: var(--strip-lane);
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--rf-radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: start;
}

button.programme-strip__lane {
  cursor: pointer;
}

@media (hover: hover) {
  button.programme-strip__lane:hover {
    background: var(--rf-color-surface-hover);
  }
}

/* The open file's tint in the sources list: the whole row, never a stripe. */
.programme-strip__lane.is-current,
.programme-strip__lane.is-current:hover {
  background: var(--p-highlight-background);
}

/* Audio and subtitles are two groups: a hairline between them, inside the lane's own height. */
.programme-strip__lane--first-subtitle::before {
  content: '';
  position: absolute;
  inset-block-start: 0;
  inset-inline: calc(var(--strip-gutter) + var(--strip-gap)) 0;
  border-top: 1px solid var(--rf-color-border);
}

.programme-strip__lane-label {
  color: var(--rf-color-text);
  padding-inline-start: 1px;
}

.programme-strip__role {
  color: var(--rf-color-text-muted);
}

/* The files of the group without the track: a third column on every row, so the times of all
   rows stay in line, only when some lane has one. */
.programme-strip--gaps :is(.programme-strip__row, .programme-strip__lane) {
  grid-template-columns: var(--strip-gutter) minmax(0, 1fr) var(--strip-tail);
}

.programme-strip--gaps :is(.programme-strip__backdrop, .programme-strip__front) {
  inset-inline-end: calc(var(--strip-tail) + var(--strip-gap) + var(--strip-scrollbar, 0px));
}

.programme-strip--gaps .programme-strip__lane--first-subtitle::before {
  inset-inline-end: calc(var(--strip-tail) + var(--strip-gap));
}

.programme-strip__gaps {
  /* The tone of the near-match lines under the files in the sources list. */
  color: var(--p-status-warn-color);
  font-size: var(--strip-label);
  white-space: nowrap;
}

.programme-strip__gap-mark,
.programme-strip__legend > .programme-strip__gap-key {
  display: none;
}

/* A narrow strip would give the gap text more room than the time: each lane has a short mark
   instead, and the legend says what the mark means. */
@container programme-strip (width < 26rem) {
  .programme-strip > * {
    --strip-tail: var(--strip-tail-mark);
  }

  .programme-strip__gap-text {
    display: none;
  }

  .programme-strip__gap-mark {
    display: inline;
  }

  .programme-strip__legend > .programme-strip__gap-key {
    display: flex;
  }
}

.programme-strip__lane .programme-strip__track {
  display: block;
}

.programme-strip__bar {
  position: absolute;
  top: 50%;
  height: var(--strip-bar);
  border-radius: 1px;
  background: var(--lane-color);
  transform: translateY(-50%);
}

/* Paler, not fainter: the fill fades while an edge in the full colour keeps the language. A bar
   faded whole went grey on the dark booth and read as a track that is off. */
.programme-strip__bar.is-pale {
  background: color-mix(in srgb, var(--lane-color) calc(var(--rf-lang-pale) * 100%), transparent);
  box-shadow: inset 0 0 0 1px var(--lane-color);
}

/* Only the forced events: few cues, so the bar is broken. */
.programme-strip__bar.is-sparse {
  background: repeating-linear-gradient(
    90deg,
    var(--lane-color) 0 0.375rem,
    transparent 0.375rem 0.625rem
  );
}

.programme-strip__bar.is-burn.is-sparse {
  border-style: dashed;
  background: transparent;
}

/* Burned into the picture: no track of its own in the output, so only its outline. */
.programme-strip__bar.is-burn {
  border: 2px solid var(--lane-color);
  background: transparent;
}

.programme-strip__playhead {
  position: absolute;
  inset-block: 0.875rem 0;
  width: 2px;
  background: var(--strip-ink);
  transform: translateX(-50%);
}

.programme-strip__time {
  position: absolute;
  top: 0;
  padding: 0 0.3125rem;
  border-radius: var(--rf-radius-sm);
  background: var(--strip-ink);
  color: var(--strip-ground);
  font-size: var(--strip-label);
  line-height: 0.875rem;
  white-space: nowrap;
  transform: translateX(-50%);
}

.programme-strip__time.is-start {
  transform: translateX(-0.5rem);
}

.programme-strip__time.is-end {
  transform: translateX(calc(-100% + 0.5rem));
}

.programme-strip__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--rf-space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

/* A chip is no taller than its row: no line box around it. */
.programme-strip__legend > li {
  display: flex;
}

.programme-strip__legend :deep(.rf-language-chip) {
  font-size: var(--rf-font-size-xs);
}

.programme-strip__key {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  line-height: 1.5rem;
}

/* The docked strip: its header row holds the fold, the legend and the facts. */
.programme-strip__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
  min-height: max(1.5rem, var(--rf-touch-target));
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: var(--rf-radius-sm);
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.programme-strip__chevron {
  transform: rotate(90deg);
  transition: transform var(--rf-duration) ease;
}

.programme-strip__toggle[aria-expanded='false'] .programme-strip__chevron {
  transform: none;
}

.programme-strip--docked .programme-strip__header {
  align-items: center;
}

.programme-strip--docked .programme-strip__legend {
  gap: 0 var(--rf-space-3);
}

.programme-strip--docked .programme-strip__body {
  grid-template-columns: minmax(0, 1fr);
}

/* The frame dots share the ruler's row: the tick labels above, the dots on the ruler line. */
.programme-strip--docked .programme-strip__row--ruler,
.programme-strip--docked .programme-strip__row--frames {
  grid-row: 1;
  grid-column: 1;
}

.programme-strip--docked .programme-strip__row--frames {
  z-index: 2;
}

.programme-strip--docked .programme-strip__ruler {
  height: var(--strip-frames);
}

/* Its name sits on the ruler line beside the dots, below the tick labels. */
.programme-strip--docked .programme-strip__row--frames > .programme-strip__gutter {
  align-self: end;
  line-height: 1;
}

.programme-strip--docked .programme-strip__dot {
  place-items: end center;
  padding-block-end: 0.125rem;
}

.programme-strip--docked [data-row='chapters'] .programme-strip__track {
  height: 0.75rem;
  margin-block-start: 0.125rem;
}

.programme-strip--docked .programme-strip__chapter {
  font-size: var(--strip-label);
  line-height: 1;
}

.programme-strip--docked .programme-strip__lanes {
  max-height: calc(var(--strip-lane) * 4);
}

/* Forced colours paint every background as the canvas: the marks keep the text colour, and the
   lane labels name the language. */
@media (forced-colors: active) {
  .programme-strip__bar,
  .programme-strip__playhead,
  .programme-strip__dot::before {
    forced-color-adjust: none;
    background: CanvasText;
  }

  .programme-strip__bar.is-burn {
    border-color: CanvasText;
    background: transparent;
  }

  .programme-strip__dot.is-current::before {
    background: Highlight;
    box-shadow: none;
  }

  .programme-strip__lane.is-current {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
</style>
