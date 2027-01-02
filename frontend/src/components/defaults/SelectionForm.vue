<script setup lang="ts">
import Select from 'primevue/select'
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import Field from '@/components/base/Field.vue'
import { describeTag } from '@/components/language/catalog'
import LanguageListEditor from '@/components/language/LanguageListEditor.vue'
import { useDefaultsStore } from '@/stores/defaults'
import { useSystemStore } from '@/stores/system'

import IssueLines from './IssueLines.vue'
import type { TrackSelection } from './model'
import { labelOf, type Option, useDefaultsOptions } from './options'
import ShownValue from './ShownValue.vue'

/** Which source tracks the defaults take: shared by the audio and the subtitle defaults. */
const { t } = useI18n()
const defaults = useDefaultsStore()
const system = useSystemStore()
const choices = useDefaultsOptions()
const id = useId()

const audio = computed(() => defaults.kind === 'audio')
const member = computed(() => (audio.value ? 'audio_defaults' : 'subtitle_defaults'))
const selection = computed(
  () => (audio.value ? defaults.audio?.selection : defaults.subtitles?.selection) as TrackSelection,
)
const container = computed(() => defaults.container ?? undefined)

function update<K extends keyof TrackSelection>(key: K, value: TrackSelection[K]): void {
  const next = { ...selection.value, [key]: value }
  if (audio.value && defaults.audio !== null) {
    defaults.setAudio({ ...defaults.audio, selection: next })
  } else if (!audio.value && defaults.subtitles !== null) {
    defaults.setSubtitles({ ...defaults.subtitles, selection: next })
  }
}

const listed = computed(() => selection.value.languages ?? [])
function names(tags: readonly string[]): string {
  return choices.list(tags.map((tag) => describeTag(system.languages, tag)?.english_name ?? tag))
}

/** An empty list means the same as none, and a preset without a list has `null`. */
function setLanguages(tags: string[]): void {
  update('languages', tags.length > 0 ? tags : null)
}

interface SelectField {
  key: Exclude<keyof TrackSelection, 'languages'>
  label: string
  options: Option<string>[]
  help?: string
}

const fields = computed<SelectField[]>(() => [
  {
    key: 'tracks_per_language',
    label: t('defaults.selection.tracksPerLanguage'),
    options: choices.tracksPerLanguage,
  },
  {
    key: 'tie_break',
    label: t('defaults.selection.tieBreak'),
    options: choices.tieBreak,
    help: t('defaults.selection.tieBreakHelp'),
  },
  {
    key: 'undetermined',
    label: t('defaults.selection.undetermined'),
    options: choices.undetermined,
  },
  {
    key: 'other_languages',
    label: t('defaults.selection.otherLanguages'),
    options: choices.otherLanguages,
  },
  { key: 'no_match', label: t('defaults.selection.noMatch'), options: choices.noMatch },
  {
    key: 'commentary',
    label: audio.value
      ? t('defaults.selection.commentaryAudio')
      : t('defaults.selection.commentary'),
    options: choices.commentary,
  },
  { key: 'order', label: t('defaults.selection.order'), options: choices.order },
  {
    key: 'default_track',
    label: t('defaults.selection.defaultTrack'),
    options: choices.defaultTrack(defaults.kind, selection.value.default_track),
  },
])
</script>

<template>
  <div class="defaults-selection">
    <fieldset
      class="defaults-selection__languages"
      :data-path="`${member}.selection.languages`"
      :aria-describedby="`${id}-languages-text`"
    >
      <legend class="defaults-selection__legend">{{ t('defaults.selection.languages') }}</legend>
      <ShownValue v-if="defaults.readOnly && listed.length > 0" :text="names(listed)" />
      <p :id="`${id}-languages-text`" class="defaults-selection__hint">
        <template v-if="listed.length === 0">{{
          audio ? t('defaults.selection.everyAudio') : t('defaults.selection.everySubtitle')
        }}</template>
      </p>
      <LanguageListEditor
        v-if="!defaults.readOnly"
        :model-value="listed"
        :label="t('defaults.selection.languages')"
        :container="container"
        @update:model-value="setLanguages"
      />
      <IssueLines :issues="defaults.issuesAt(`${member}.selection.languages`)" />
    </fieldset>
    <div class="defaults-selection__grid">
      <Field
        v-for="field in fields"
        :key="field.key"
        :label="field.label"
        :help="field.help"
        :path="`${member}.selection.${field.key}`"
        :issues="defaults.issuesAt(`${member}.selection.${field.key}`)"
        stacked
      >
        <template #default="{ id: inputId, labelId, invalid }">
          <ShownValue
            v-if="defaults.readOnly"
            :text="labelOf(field.options, selection[field.key])"
            :data-field="field.key"
          />
          <Select
            v-else
            :input-id="inputId"
            :ariaLabelledby="labelId"
            :invalid="invalid"
            :model-value="selection[field.key]"
            :options="field.options"
            option-label="label"
            option-value="value"
            fluid
            :data-field="field.key"
            @update:model-value="update(field.key, $event)"
          />
        </template>
      </Field>
    </div>
  </div>
</template>

<style scoped>
.defaults-selection {
  display: grid;
  gap: var(--rf-space-4);
}

.defaults-selection__languages {
  display: grid;
  gap: var(--rf-space-2);
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.defaults-selection__legend {
  margin-bottom: var(--rf-space-1);
  padding: 0;
  font-weight: var(--rf-font-weight-medium);
}

.defaults-selection__hint {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.defaults-selection__hint:empty {
  display: none;
}

.defaults-selection__grid {
  display: grid;
  align-items: end;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--rf-space-3) var(--rf-space-4);
}
</style>
