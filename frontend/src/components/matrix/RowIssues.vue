<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Fix, ValidationIssue } from '@/api/types'
import { bySeverity, SEVERITY_ICON, useSeverityLabel } from '@/components/base/severity'
import { useEditorStore } from '@/stores/editor'

import FixButtons from './FixButtons.vue'

/** One matrix row's own errors and warnings with their fixes; its notes folded. */
const props = defineProps<{
  sourceId: string
  label: string
  /** The issues of this file that the group does not share. */
  issues: ValidationIssue[]
  /** How many of its errors and warnings the group shares, shown above the table. */
  shared: number
  /** The number of files in the group. */
  count: number
  /** The id of the title, which names the popover. */
  titleId: string
}>()

const emit = defineEmits<{ done: [] }>()

const { t } = useI18n()
const severityLabel = useSeverityLabel()
const editor = useEditorStore()

const problems = computed(() => bySeverity(props.issues.filter((i) => i.severity !== 'info')))
const notes = computed(() => props.issues.filter((issue) => issue.severity === 'info'))
/** The first problem with a fix: its first fix takes the focus when the popover opens. */
const firstFixable = computed(() => problems.value.find((issue) => (issue.fixes ?? []).length > 0))
const fixable = computed(() => firstFixable.value !== undefined)
/** `autofocus`, which the popover moves the focus to; not a typed attribute of `summary`. */
const notesFocus = computed((): Record<string, string> => (fixable.value ? {} : { autofocus: '' }))
/** With no control at all, the title takes the focus: the popover lives outside the dialog. */
const titleFocus = computed((): Record<string, string> =>
  fixable.value || notes.value.length > 0 ? {} : { autofocus: '', tabindex: '-1' },
)
/** Every fix button waits for the fix under way, so that two fixes never race. */
const applying = ref<Fix | null>(null)

async function apply(fix: Fix): Promise<void> {
  if (applying.value !== null) return
  applying.value = fix
  try {
    await editor.applyRowFix(props.sourceId, fix)
    emit('done')
  } finally {
    applying.value = null
  }
}
</script>

<template>
  <div class="row-issues">
    <p :id="titleId" class="row-issues__title" v-bind="titleFocus">
      {{ t('matrix.issues.title', { label }) }}
    </p>
    <p v-if="problems.length === 0" class="row-issues__none">
      {{ shared > 0 ? t('matrix.issues.noneOwn') : t('matrix.issues.none') }}
    </p>
    <ul v-else class="row-issues__list">
      <li
        v-for="(issue, index) in problems"
        :key="`${issue.code}:${index}`"
        class="row-issues__issue"
        :data-severity="issue.severity"
        :data-code="issue.code"
      >
        <component
          :is="SEVERITY_ICON[issue.severity]"
          class="row-issues__icon"
          :size="16"
          aria-hidden="true"
        />
        <span>
          <span class="rf-sr-only">{{ severityLabel(issue.severity) }}: </span>
          {{ issue.message }}
        </span>
        <FixButtons
          v-if="(issue.fixes ?? []).length > 0"
          class="row-issues__fixes"
          :fixes="issue.fixes ?? []"
          :label="label"
          :count="count"
          :applying="applying"
          :autofocus-first="issue === firstFixable"
          @apply="apply"
        />
      </li>
    </ul>
    <p v-if="shared > 0" class="row-issues__shared" data-role="shared">
      {{ t('matrix.issues.shared', shared) }}
    </p>
    <details v-if="notes.length > 0" class="row-issues__notes">
      <!-- The popover lives outside the matrix dialog: without the focus, Tab never reaches it.
           Its focus trap counts a summary only with a tabindex. -->
      <summary tabindex="0" v-bind="notesFocus">
        {{ t('matrix.issues.notes', notes.length) }}
      </summary>
      <ul class="row-issues__list">
        <li v-for="(issue, index) in notes" :key="`${issue.code}:${index}`" data-severity="info">
          {{ issue.message }}
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.row-issues {
  display: grid;
  gap: var(--rf-space-2);
  max-width: 36rem;
}

.row-issues p {
  margin: 0;
}

.row-issues__title {
  font-weight: var(--rf-font-weight-medium);
}

.row-issues__none,
.row-issues__shared,
.row-issues__notes {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.row-issues__list {
  display: grid;
  gap: var(--rf-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.row-issues__issue {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: var(--rf-space-1) var(--rf-space-2);
}

.row-issues__issue[data-severity='error'] .row-issues__icon {
  color: var(--p-status-error-color);
}

.row-issues__issue[data-severity='warning'] .row-issues__icon {
  color: var(--p-status-warn-color);
}

.row-issues__icon {
  margin-top: 0.15rem;
}

.row-issues__fixes {
  grid-column: 2;
}
</style>
