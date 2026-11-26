<script setup lang="ts">
// The group's chapter-name policy: each file keeps its source's names, or gets numbered ones.
import SelectButton from 'primevue/selectbutton'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import type { JobTemplate } from '@/api/types'
import Field from '@/components/base/Field.vue'
import { useEditorStore } from '@/stores/editor'

type Policy = JobTemplate['chapter_name_policy']

const { t } = useI18n()
const editor = useEditorStore()

const policy = computed<Policy>(() => editor.currentTemplate?.chapter_name_policy ?? 'source')

const options = computed(() => [
  { label: t('group.chapterNames.source'), value: 'source' },
  { label: t('group.chapterNames.generated'), value: 'generated' },
])

async function choose(value: Policy | null): Promise<void> {
  if (value === null || value === policy.value) return
  await editor.patchTemplate([{ op: 'add', path: '/chapter_name_policy', value }])
}
</script>

<template>
  <Field :label="t('group.chapterNames.label')" :help="t('group.chapterNames.help')">
    <template #default="{ labelId }">
      <SelectButton
        :model-value="policy"
        :options="options"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        :ariaLabelledby="labelId"
        size="small"
        data-field="chapter-names"
        @update:model-value="choose"
      />
    </template>
  </Field>
</template>
