<script setup lang="ts">
import {
  Copy,
  Download,
  Lock,
  Pencil,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Star,
  Trash2,
  UserRound,
} from '@lucide/vue'
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Preset, Schemas } from '@/api/types'
import KeyValue from '@/components/base/KeyValue.vue'
import Section from '@/components/base/Section.vue'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { formatList } from '@/components/shell/format'
import { useDefaultsStore } from '@/stores/defaults'
import { useSystemStore } from '@/stores/system'

import PresetNaming from './PresetNaming.vue'

const props = defineProps<{
  preset: Preset
  isDefault: boolean
  /** A job is open: the preset can be applied to it. */
  canApply: boolean
  /** The open job's settings can be saved into a user preset. */
  canUpdate: boolean
  busy: boolean
}>()

const emit = defineEmits<{
  apply: []
  duplicate: []
  rename: []
  update: []
  remove: []
  makeDefault: []
  export: []
}>()

const { t, n, locale } = useI18n()
const updateNoteId = useId()
const system = useSystemStore()
const defaultsDialog = useDefaultsStore()

type CodecRule = Schemas['AudioCodecRule']
type Selection = Schemas['TrackSelection']

const container = computed(() => {
  const id = props.preset.output?.container
  if (id === undefined) return null
  return system.definitions?.containers?.[id]?.label ?? id.toUpperCase()
})

const video = computed(() => {
  const settings = props.preset.video
  if (settings === undefined) return null
  if (settings.passthrough) return t('presets.details.videoCopy')
  const encoder = system.definitions?.video_encoders?.[settings.encoder]
  const name = encoder?.label ?? settings.encoder
  const control = settings.rate_control
  if (control === undefined) return name
  if (control.mode === 'bitrate') {
    return t('presets.details.videoBitrate', { encoder: name, kbps: n(control.kbps) })
  }
  const scale = encoder?.rate_control?.quality?.label
  const value = n(control.value, { maximumFractionDigits: 2 })
  return t('presets.details.videoQuality', {
    encoder: name,
    quality: scale ? t('presets.value.onScale', { scale, value }) : value,
  })
})

const size = computed(() => {
  const given = props.preset.dimensions?.size
  if (given === undefined) return null
  switch (given.mode) {
    case 'source':
      return t('presets.details.sizeSource')
    case 'fit':
      return t('presets.details.sizeFit', { width: given.width, height: given.height })
    case 'width':
      return t('presets.details.sizeWidth', { width: given.width })
    case 'height':
      return t('presets.details.sizeHeight', { height: given.height })
  }
  return null
})

function tracks(selection: Selection | undefined): string {
  switch (selection?.tracks_per_language) {
    case 'first':
      return t('presets.details.tracksFirst')
    case 'all':
      return t('presets.details.tracksAll')
    case 'none':
      return t('presets.details.tracksNone')
  }
  return ''
}

function languages(selection: Selection | undefined): string {
  const list = selection?.languages
  return list === null || list === undefined
    ? t('presets.details.languagesSettings')
    : formatList(list, locale.value)
}

function selectionWords(selection: Selection | undefined): string {
  return [tracks(selection), languages(selection)].filter((part) => part !== '').join(' · ')
}

function codecRule(rule: CodecRule): string {
  const codec =
    system.definitions?.audio_encoders?.[rule.codec]?.label ??
    system.definitions?.passthru_codecs?.[rule.codec]?.label ??
    rule.codec
  const mixdown = system.definitions?.mixdowns?.[rule.mixdown]?.label ?? rule.mixdown
  const parts = [codec, mixdown]
  if (rule.max_bitrate !== null && rule.max_bitrate !== undefined) {
    parts.push(t('presets.details.kbps', { kbps: n(rule.max_bitrate) }))
  }
  return parts.join(' · ')
}

/** Explicit track rules (a saved group) take the place of the defaults of their kind. */
function ownRules(rules: readonly unknown[] | undefined): string | null {
  const count = rules?.length ?? 0
  return count > 0 ? t('presets.details.ownRules', { n: count }, count) : null
}

const audio = computed(() => {
  const own = ownRules(props.preset.audio_rules)
  if (own !== null) return { selection: own, rules: null, passthru: null }
  const defaults = props.preset.audio_defaults
  if (defaults === undefined) return null
  const rules = defaults.codec_rules?.map(codecRule) ?? []
  const passthru = defaults.passthru?.allowed ?? []
  return {
    selection: selectionWords(defaults.selection),
    rules: rules.length > 0 ? formatList(rules, locale.value) : t('presets.details.noRules'),
    passthru: passthru.length > 0 ? formatList(passthru, locale.value) : null,
  }
})

const subtitles = computed(() => {
  const own = ownRules(props.preset.subtitle_rules)
  if (own !== null) return { selection: own, burnIn: null }
  const defaults = props.preset.subtitle_defaults
  if (defaults === undefined) return null
  let burnIn = ''
  switch (defaults.burn_in) {
    case 'none':
      burnIn = t('presets.details.burnNone')
      break
    case 'foreign_audio':
      burnIn = t('presets.details.burnForeign')
      break
    case 'first':
      burnIn = t('presets.details.burnFirst')
      break
    case 'foreign_audio_then_first':
      burnIn = t('presets.details.burnForeignThenFirst')
      break
  }
  return {
    selection: selectionWords(defaults.selection),
    burnIn,
  }
})
</script>

<template>
  <article class="preset-details" :data-preset="preset.id">
    <header class="preset-details__header">
      <div class="preset-details__title">
        <h2 class="preset-details__name">{{ preset.name }}</h2>
        <span v-if="preset.built_in" class="preset-details__badge" data-badge="built-in">
          <Lock :size="14" aria-hidden="true" />
          {{ t('presets.details.locked') }}
        </span>
        <span v-else class="preset-details__badge" data-badge="user">
          <UserRound :size="14" aria-hidden="true" />
          {{ t('presets.details.userPreset') }}
        </span>
        <span v-if="isDefault" class="preset-details__badge" data-badge="default">
          <Star :size="14" aria-hidden="true" />
          {{ t('presets.default') }}
        </span>
      </div>
      <p class="preset-details__description">
        {{ preset.description || t('presets.details.noDescription') }}
      </p>
      <div class="preset-details__actions" role="group" :aria-label="t('presets.details.actions')">
        <FocusSafeButton
          size="small"
          class="preset-details__apply"
          :label="t('presets.details.apply')"
          :disabled="!canApply || busy"
          @click="emit('apply')"
        >
          <template #icon><Play :size="16" aria-hidden="true" /></template>
        </FocusSafeButton>
        <FocusSafeButton
          size="small"
          severity="secondary"
          class="preset-details__duplicate"
          :label="t('presets.details.duplicate')"
          :disabled="busy"
          @click="emit('duplicate')"
        >
          <template #icon><Copy :size="16" aria-hidden="true" /></template>
        </FocusSafeButton>
        <template v-if="!preset.built_in">
          <FocusSafeButton
            size="small"
            severity="secondary"
            class="preset-details__rename"
            :label="t('presets.details.rename')"
            :disabled="busy"
            @click="emit('rename')"
          >
            <template #icon><Pencil :size="16" aria-hidden="true" /></template>
          </FocusSafeButton>
          <FocusSafeButton
            v-tooltip.bottom="canUpdate ? undefined : t('presets.details.updateNoJob')"
            :aria-describedby="canUpdate ? undefined : updateNoteId"
            size="small"
            severity="secondary"
            class="preset-details__update"
            :label="t('presets.details.update')"
            :disabled="!canUpdate || busy"
            @click="emit('update')"
          >
            <template #icon><RefreshCw :size="16" aria-hidden="true" /></template>
          </FocusSafeButton>
        </template>
        <FocusSafeButton
          size="small"
          severity="secondary"
          class="preset-details__default"
          :label="t('presets.details.makeDefault')"
          :disabled="isDefault || busy"
          :aria-pressed="isDefault"
          @click="emit('makeDefault')"
        >
          <template #icon><Star :size="16" aria-hidden="true" /></template>
        </FocusSafeButton>
        <FocusSafeButton
          size="small"
          severity="secondary"
          class="preset-details__export"
          :label="t('presets.details.export')"
          :disabled="busy"
          @click="emit('export')"
        >
          <template #icon><Download :size="16" aria-hidden="true" /></template>
        </FocusSafeButton>
        <FocusSafeButton
          v-if="!preset.built_in"
          size="small"
          severity="danger"
          outlined
          class="preset-details__delete"
          :label="t('presets.details.delete')"
          :disabled="busy"
          @click="emit('remove')"
        >
          <template #icon><Trash2 :size="16" aria-hidden="true" /></template>
        </FocusSafeButton>
      </div>
      <p v-if="preset.built_in" class="preset-details__hint">
        {{ t('presets.details.lockedHint') }}
      </p>
      <p v-else-if="!canUpdate" :id="updateNoteId" class="preset-details__update-note">
        {{ t('presets.details.updateNoJob') }}
      </p>
    </header>

    <Section :title="t('presets.details.settings')">
      <template #actions>
        <FocusSafeButton
          size="small"
          severity="secondary"
          data-action="audio-defaults"
          aria-haspopup="dialog"
          :label="t('presets.details.audioDefaults')"
          @click="defaultsDialog.open('audio', { kind: 'preset', presetId: preset.id })"
        >
          <template #icon><SlidersHorizontal :size="16" aria-hidden="true" /></template>
        </FocusSafeButton>
        <FocusSafeButton
          size="small"
          severity="secondary"
          data-action="subtitle-defaults"
          aria-haspopup="dialog"
          :label="t('presets.details.subtitleDefaults')"
          @click="defaultsDialog.open('subtitles', { kind: 'preset', presetId: preset.id })"
        >
          <template #icon><SlidersHorizontal :size="16" aria-hidden="true" /></template>
        </FocusSafeButton>
      </template>
      <dl class="rf-kv-list preset-details__summary">
        <KeyValue :label="t('presets.details.category')" :value="preset.category" />
        <KeyValue :label="t('presets.details.container')" :value="container" />
        <KeyValue :label="t('presets.details.video')" :value="video" />
        <KeyValue :label="t('presets.details.size')" :value="size" />
        <template v-if="audio">
          <KeyValue :label="t('presets.details.audioTracks')" :value="audio.selection" />
          <KeyValue
            v-if="audio.rules"
            :label="t('presets.details.audioCodecs')"
            :value="audio.rules"
          />
          <KeyValue
            v-if="audio.passthru"
            :label="t('presets.details.passthru')"
            :value="audio.passthru"
          />
        </template>
        <template v-if="subtitles">
          <KeyValue :label="t('presets.details.subtitleTracks')" :value="subtitles.selection" />
          <KeyValue
            v-if="subtitles.burnIn !== null"
            :label="t('presets.details.burnIn')"
            :value="subtitles.burnIn"
          />
        </template>
      </dl>
    </Section>

    <Section :title="t('presets.details.naming')">
      <PresetNaming :preset="preset" />
    </Section>
  </article>
</template>

<style scoped>
.preset-details {
  display: grid;
  gap: var(--rf-space-5);
  align-content: start;
}

.preset-details__header {
  display: grid;
  gap: var(--rf-space-2);
}

.preset-details__title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2) var(--rf-space-3);
}

.preset-details__name {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
  font-size: var(--rf-text-title);
  line-height: var(--rf-line-height-tight);
}

/* What the preset is, in words: a label, never a colour. */
.preset-details__badge {
  display: inline-flex;
  align-items: center;
  gap: var(--rf-space-1);
  padding: 0 var(--rf-space-2);
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-sm);
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  line-height: 1.5rem;
}

.preset-details__badge svg {
  flex: none;
}

.preset-details__description {
  max-width: 72ch;
  overflow-wrap: anywhere;
  margin: 0;
  color: var(--rf-color-text-muted);
}

.preset-details__hint {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.preset-details__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
  margin-top: var(--rf-space-2);
}

/* The disabled button's tooltip, for a finger that does not think of tapping it. */
.preset-details__update-note {
  display: none;
}

@media (pointer: coarse) {
  .preset-details__update-note {
    display: block;
    margin: var(--rf-space-2) 0 0;
    color: var(--rf-color-text-muted);
    font-size: var(--rf-font-size-sm);
  }
}
</style>
