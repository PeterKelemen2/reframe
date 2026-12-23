<script setup lang="ts">
import { Eraser } from '@lucide/vue'
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { ACTIVITY_KINDS, type ActivityKind, describeEntry } from '@/components/queue/activityLines'
import { TONE_ICON } from '@/components/queue/stateIcons'
import { useActivityStore } from '@/stores/activity'

const { t, locale } = useI18n()
const activity = useActivityStore()

type Filter = ActivityKind | 'all'
const filter = ref<Filter>('all')

function kindLabel(kind: Filter): string {
  switch (kind) {
    case 'all':
      return t('queue.activity.kinds.all')
    case 'jobs':
      return t('queue.activity.kinds.jobs')
    case 'queue':
      return t('queue.activity.kinds.queue')
    case 'system':
      return t('queue.activity.kinds.system')
    case 'warnings':
      return t('queue.activity.kinds.warnings')
    case 'notifications':
      return t('queue.activity.kinds.notifications')
    case 'tasks':
      return t('queue.activity.kinds.tasks')
  }
}

const filters = computed(() =>
  (['all', ...ACTIVITY_KINDS] as Filter[]).map((value) => ({ value, label: kindLabel(value) })),
)

const time = computed(() => new Intl.DateTimeFormat(locale.value, { timeStyle: 'medium' }))

function jobName(jobId: string): string {
  return activity.jobName(jobId) ?? t('queue.activity.unknownJob', { id: jobId.slice(0, 8) })
}

/** Newest first. */
const lines = computed(() =>
  activity.entries
    .flatMap((entry) => {
      const line = describeEntry(entry, t, jobName)
      return line === null ? [] : [{ entry, line }]
    })
    .filter(({ line }) => filter.value === 'all' || line.kind === filter.value)
    .toReversed(),
)
</script>

<template>
  <main class="activity-view" data-view="activity">
    <header class="activity-view__header">
      <h1 class="activity-view__title">{{ t('app.views.activity') }}</h1>
      <SelectButton
        v-model="filter"
        :options="filters"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        :pt="{ root: { 'aria-label': t('queue.activity.filter') } }"
        class="activity-view__filter"
        data-field="filter"
      />
      <Button
        class="activity-view__clear"
        size="small"
        severity="secondary"
        outlined
        data-action="clear"
        :label="t('queue.activity.clear')"
        :disabled="activity.entries.length === 0"
        @click="activity.clear()"
      >
        <template #icon><Eraser :size="16" aria-hidden="true" /></template>
      </Button>
    </header>
    <div class="activity-view__body">
      <p v-if="lines.length === 0" class="activity-view__empty" data-state="empty">
        {{ filter === 'all' ? t('queue.activity.empty') : t('queue.activity.noneOfKind') }}
      </p>
      <ol v-else class="activity-view__list" :aria-label="t('queue.activity.label')">
        <li
          v-for="{ entry, line } in lines"
          :key="entry.id"
          class="activity-view__entry"
          :data-kind="line.kind"
          :data-type="entry.event.type"
        >
          <time class="activity-view__time rf-mono" :datetime="entry.at.toISOString()">
            {{ time.format(entry.at) }}
          </time>
          <span class="activity-view__mark" :data-tone="line.tone">
            <component :is="TONE_ICON[line.tone]" :size="16" aria-hidden="true" />
            <span class="rf-sr-only">{{ kindLabel(line.kind) }}</span>
          </span>
          <div class="activity-view__text">
            <span data-field="text">{{ line.text }}</span>
            <span v-if="line.detail" class="activity-view__detail" data-field="detail">
              {{ line.detail }}
            </span>
          </div>
        </li>
      </ol>
    </div>
  </main>
</template>

<style scoped>
.activity-view {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.activity-view__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-3) var(--rf-space-5);
  padding: var(--rf-space-4);
}

.activity-view__title {
  margin: 0;
  font-size: var(--rf-text-title);
  line-height: var(--rf-line-height-tight);
}

/* The background makes wrapped lines one block. */
:root[data-layout='phone'] .activity-view__filter {
  flex-wrap: wrap;
  max-width: 100%;
  border-radius: var(--p-togglebutton-border-radius);
  background: var(--p-togglebutton-background);
}

:root[data-layout='phone'] .activity-view__filter :deep(.p-togglebutton) {
  flex: 1 1 auto;
}

.activity-view__clear {
  margin-inline-start: auto;
}

.activity-view__body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 var(--rf-space-4) var(--rf-space-4);
}

.activity-view__empty {
  margin: 0;
  color: var(--rf-color-text-muted);
}

/* The lines of a log in one hairline panel, newest at the top. */
.activity-view__list {
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-lg);
  background: var(--rf-color-surface);
  list-style: none;
}

.activity-view__entry {
  display: grid;
  grid-template-columns: max-content 1rem minmax(0, 1fr);
  align-items: start;
  gap: var(--rf-space-3);
  padding: var(--rf-space-2) var(--rf-space-4);
}

.activity-view__entry + .activity-view__entry {
  border-top: 1px solid var(--rf-color-border);
}

@media (hover: hover) {
  .activity-view__entry:hover {
    background: var(--rf-color-surface-hover);
  }
}

/* Time and icon sit on the first line of the text. */
.activity-view__time {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  line-height: calc(var(--rf-line-height) * 1rem);
}

.activity-view__mark {
  display: inline-flex;
  align-items: center;
  height: calc(var(--rf-line-height) * 1rem);
  color: var(--rf-color-text-muted);
}

.activity-view__mark[data-tone='ok'] {
  color: var(--p-status-ok-color);
}

.activity-view__mark[data-tone='busy'] {
  color: var(--rf-color-text);
}

.activity-view__mark[data-tone='warn'] {
  color: var(--p-status-warn-color);
}

.activity-view__mark[data-tone='error'] {
  color: var(--p-status-error-color);
}

.activity-view__text {
  display: grid;
  gap: var(--rf-space-1);
  min-width: 0;
  overflow-wrap: anywhere;
}

.activity-view__detail {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
  overflow-wrap: anywhere;
}

/* The time above its line: beside it, the text of a narrow screen is a few words wide. */
:root[data-layout='phone'] .activity-view__entry {
  grid-template-columns: 1rem minmax(0, 1fr);
  grid-template-areas:
    'mark time'
    '. text';
  column-gap: var(--rf-space-2);
  row-gap: 0;
  padding-inline: var(--rf-space-3);
}

:root[data-layout='phone'] .activity-view__time {
  grid-area: time;
}

:root[data-layout='phone'] .activity-view__mark {
  grid-area: mark;
}

:root[data-layout='phone'] .activity-view__text {
  grid-area: text;
}
</style>
