<script setup lang="ts">
import Button from 'primevue/button'
import { computed, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Fix } from '@/api/types'

/**
 * An issue's fixes in the matrix, grouped by what each changes: one file's own settings, the
 * whole group, or the app's settings. The caption before each group says which.
 */
const props = defineProps<{
  fixes: Fix[]
  /** The row's label (`E05`); `null` in the group's line, where a file fix is the group's. */
  label: string | null
  /** The number of files in the group. */
  count: number
  /** The fix under way: every button waits for it. */
  applying: Fix | null
  /** The first button takes the focus when the popover opens. */
  autofocusFirst?: boolean
}>()

const emit = defineEmits<{ apply: [fix: Fix] }>()

const { t } = useI18n()
const id = useId()

type Scope = 'file' | 'group' | 'settings'

function scopeOf(fix: Fix): Scope {
  if (fix.target === 'settings') return 'settings'
  return fix.target === 'job' && props.label !== null ? 'file' : 'group'
}

const groups = computed(() => {
  const found = new Map<Scope, Fix[]>()
  for (const fix of props.fixes) {
    const scope = scopeOf(fix)
    found.set(scope, [...(found.get(scope) ?? []), fix])
  }
  return [...found].map(([scope, fixes]) => ({ scope, fixes }))
})

function caption(scope: Scope): string {
  if (scope === 'file') return t('matrix.fix.file', { label: props.label ?? '' })
  if (scope === 'settings') return t('matrix.fix.settings')
  return t('matrix.fix.group', { n: props.count }, props.count)
}
</script>

<template>
  <span class="fix-buttons">
    <span
      v-for="(group, at) in groups"
      :key="group.scope"
      role="group"
      class="fix-buttons__group"
      :aria-labelledby="`${id}-${group.scope}`"
      :data-scope="group.scope"
    >
      <span :id="`${id}-${group.scope}`" class="fix-buttons__scope">{{
        caption(group.scope)
      }}</span>
      <Button
        v-for="(fix, index) in group.fixes"
        :key="fix.label"
        size="small"
        severity="secondary"
        outlined
        :label="fix.label"
        :loading="applying === fix"
        :disabled="applying !== null"
        :autofocus="(autofocusFirst && at === 0 && index === 0) || undefined"
        data-role="fix"
        :data-scope="group.scope"
        @click="emit('apply', fix)"
      />
    </span>
  </span>
</template>

<style scoped>
.fix-buttons {
  display: grid;
  gap: var(--rf-space-1);
}

.fix-buttons__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2);
}

.fix-buttons__scope {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}
</style>
