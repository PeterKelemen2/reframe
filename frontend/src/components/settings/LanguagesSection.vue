<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

import type { ValidationIssue } from '@/api/types'
import Field from '@/components/base/Field.vue'
import Section from '@/components/base/Section.vue'
import LanguageListEditor from '@/components/language/LanguageListEditor.vue'

import { useSetting, useSettingsLocked } from './useSetting'

const { t } = useI18n()
const locked = useSettingsLocked()

/**
 * A language list setting that shows a change before the server answers, so that a second
 * move or add builds on the first.
 */
function useLanguageList(pointer: string) {
  const setting = useSetting<string[]>(pointer)
  const pending = shallowRef<string[] | null>(null)
  async function save(next: string[]): Promise<void> {
    pending.value = next
    try {
      await setting.save(next)
    } finally {
      if (pending.value === next) pending.value = null
    }
  }
  const value = computed(() => pending.value ?? setting.value.value ?? [])
  return {
    value,
    issues: computed(() => setting.issues.value.map((issue) => plainIssue(issue, value.value))),
    save,
  }
}

/** The server words a tag of the wrong shape as its schema pattern: it gets a sentence. */
function plainIssue(issue: ValidationIssue, list: readonly string[]): ValidationIssue {
  const place = /^languages\.\w+\.(\d+)$/.exec(issue.path)?.[1]
  const tag = place === undefined ? undefined : list[Number(place)]
  if (issue.code !== 'settings.invalid' || tag === undefined) return issue
  return { ...issue, message: t('settings.languages.refusedTag', { tag }) }
}

const favourites = useLanguageList('/languages/favourites')
</script>

<template>
  <Section :title="t('settings.languages.title')">
    <Field
      :label="t('settings.languages.favourites')"
      :issues="favourites.issues.value"
      stacked
      data-field="favourites"
    >
      <template #default="{ id, labelId }">
        <p class="languages-section__help" data-field="favourites-help">
          {{ t('settings.languages.favouritesHelp') }}
        </p>
        <LanguageListEditor
          :model-value="favourites.value.value"
          :label="t('settings.languages.favourites')"
          :input-id="id"
          :labelledby="labelId"
          :disabled="locked"
          colored
          @update:model-value="favourites.save($event)"
        />
      </template>
    </Field>
  </Section>
</template>

<style scoped>
.languages-section__help {
  max-width: 72ch;
  margin: 0 0 var(--rf-space-2);
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}
</style>
