<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { useI18n } from 'vue-i18n'

import type { Fix, ValidationIssue } from '@/api/types'
import { bySeverity, SEVERITY_ICON, useSeverityLabel } from '@/components/base/severity'
import { formatList } from '@/components/shell/format'
import { useEditorStore } from '@/stores/editor'

import FixButtons from './FixButtons.vue'

interface SharedLine {
  issue: ValidationIssue
  /** The labels of the files without it (`E11`). */
  without: string[]
}

/** The issues (nearly) every file has, once above the rows; a fix here is the group's. */
const props = defineProps<{
  issues: SharedLine[]
  /** The number of files in the group. */
  count: number
}>()

const { t, locale } = useI18n()
const severityLabel = useSeverityLabel()
const editor = useEditorStore()
const titleId = `${useId()}-shared`

const problems = computed(() =>
  bySeverity(props.issues.map((line) => line.issue).filter((i) => i.severity !== 'info')),
)
const notes = computed(() =>
  props.issues.map((line) => line.issue).filter((issue) => issue.severity === 'info'),
)
const withoutOf = computed(() => new Map(props.issues.map((line) => [line.issue, line.without])))
const everyFile = computed(() => props.issues.every((line) => line.without.length === 0))

function without(issue: ValidationIssue): string {
  const labels = withoutOf.value.get(issue) ?? []
  return labels.length === 0
    ? ''
    : t('matrix.shared.without', { files: formatList(labels, locale.value) })
}

const applying = ref<Fix | null>(null)

async function apply(fix: Fix): Promise<void> {
  if (applying.value !== null) return
  applying.value = fix
  try {
    await editor.applyGroupFix(fix)
  } finally {
    applying.value = null
  }
}
</script>

<template>
  <section class="group-issues" :aria-labelledby="titleId" data-role="shared-issues">
    <p :id="titleId" class="group-issues__title">
      {{
        everyFile ? t('matrix.shared.title', { n: count }) : t('matrix.shared.most', { n: count })
      }}
    </p>
    <ul v-if="problems.length > 0" class="group-issues__list">
      <li
        v-for="(issue, index) in problems"
        :key="`${issue.code}:${issue.path}:${index}`"
        class="group-issues__issue"
        :data-severity="issue.severity"
        :data-code="issue.code"
      >
        <component
          :is="SEVERITY_ICON[issue.severity]"
          class="group-issues__icon"
          :size="16"
          aria-hidden="true"
        />
        <span class="group-issues__message">
          <span class="rf-sr-only">{{ severityLabel(issue.severity) }}: </span>
          {{ issue.message }}
          <span v-if="without(issue)" class="group-issues__without" data-role="without">{{
            without(issue)
          }}</span>
        </span>
        <FixButtons
          v-if="(issue.fixes ?? []).length > 0"
          class="group-issues__fixes"
          :fixes="issue.fixes ?? []"
          :label="null"
          :count="count"
          :applying="applying"
          @apply="apply"
        />
      </li>
    </ul>
    <details v-if="notes.length > 0" class="group-issues__notes">
      <summary>{{ t('matrix.issues.notes', notes.length) }}</summary>
      <ul class="group-issues__list">
        <li v-for="(issue, index) in notes" :key="`${issue.code}:${index}`" data-severity="info">
          {{ issue.message }} {{ without(issue) }}
        </li>
      </ul>
    </details>
  </section>
</template>

<style scoped>
.group-issues {
  display: grid;
  gap: var(--rf-space-1);
  margin-bottom: var(--rf-space-2);
}

.group-issues p {
  margin: 0;
}

.group-issues__title {
  font-weight: var(--rf-font-weight-medium);
}

.group-issues__list {
  display: grid;
  gap: var(--rf-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.group-issues__issue {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--rf-space-1) var(--rf-space-3);
  /* The rows under it are what the dialog is for: a line a little taller than its buttons. */
  padding: var(--rf-space-1) var(--rf-space-3);
  border: 1px solid var(--rf-issue-border);
  border-radius: var(--rf-radius-md);
  background: var(--rf-issue-background);
}

.group-issues__issue[data-severity='error'] {
  --rf-issue-accent: var(--p-status-error-color);
  --rf-issue-border: var(--p-status-error-border-color);
  --rf-issue-background: var(--p-status-error-background);
}

.group-issues__issue[data-severity='warning'] {
  --rf-issue-accent: var(--p-status-warn-color);
  --rf-issue-border: var(--p-status-warn-border-color);
  --rf-issue-background: var(--p-status-warn-background);
}

/* Secondary words on the status tint are ink at a smaller size, not grey on a hue. */
.group-issues__without,
.group-issues__issue :deep(.fix-buttons__scope) {
  color: var(--rf-color-text);
  font-size: var(--rf-font-size-sm);
}

.group-issues__icon {
  color: var(--rf-issue-accent);
}

.group-issues__notes {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.group-issues__notes summary {
  cursor: pointer;
}

.group-issues__notes .group-issues__list {
  margin-top: var(--rf-space-1);
}

@media (width < 60rem) {
  .group-issues__issue {
    grid-template-columns: auto minmax(0, 1fr);
  }

  .group-issues__fixes {
    grid-column: 2;
  }
}
</style>
