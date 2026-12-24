<script setup lang="ts">
import { CircleCheck, TriangleAlert, X } from '@lucide/vue'
import Button from 'primevue/button'
import { computed, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { type BuildNotice, useSystemStore } from '@/stores/system'

/** What the last install or switch came to: the build in use, and what is lost with it. */
const props = defineProps<{
  notice: BuildNotice
  /** The build's short name. */
  name: string
  /** The build in use before; `null` when it cannot be used again. */
  previous: { id: string; name: string } | null
  /** No switch can start now. */
  disabled: boolean
}>()
defineEmits<{ switchBack: [id: string]; close: [] }>()

const { t } = useI18n()
const system = useSystemStore()
const root = useTemplateRef<HTMLElement>('root')

const lost = computed(() =>
  props.notice.lostEncoders.map((id) => ({
    id,
    label:
      system.definitions?.video_encoders?.[id]?.label ??
      system.definitions?.audio_encoders?.[id]?.label ??
      null,
  })),
)
const warns = computed(
  () => lost.value.length > 0 || props.notice.notSaved !== null || props.notice.notUsed !== null,
)
const headline = computed(() => {
  const named = { version: props.name }
  if (props.notice.notUsed !== null) return t('settings.toolBuilds.notice.chosen', named)
  if (props.notice.used) return t('settings.toolBuilds.notice.used', named)
  return t('settings.toolBuilds.notice.installed', named)
})

defineExpose({ focus: () => root.value?.focus() })
</script>

<template>
  <div
    ref="root"
    class="build-notice"
    :class="{ 'build-notice--warn': warns }"
    tabindex="-1"
    data-field="build-notice"
    :data-build-id="notice.id"
  >
    <TriangleAlert v-if="warns" class="build-notice__icon" :size="18" aria-hidden="true" />
    <CircleCheck v-else class="build-notice__icon" :size="18" aria-hidden="true" />
    <div class="build-notice__body">
      <div class="build-notice__text" role="status">
        <p class="build-notice__headline">{{ headline }}</p>
        <p v-if="notice.notUsed" data-field="not-used">{{ notice.notUsed }}</p>
        <template v-if="lost.length > 0">
          <p>{{ t('settings.toolBuilds.notice.lost', lost.length) }}</p>
          <ul data-field="lost-encoders">
            <li v-for="encoder in lost" :key="encoder.id" :data-encoder="encoder.id">
              {{
                encoder.label === null
                  ? encoder.id
                  : t('settings.builds.buildName', { label: encoder.label, name: encoder.id })
              }}
            </li>
          </ul>
        </template>
        <p v-if="notice.notSaved" data-field="not-saved">
          {{ t('settings.toolBuilds.notice.notSaved', { reason: notice.notSaved }) }}
        </p>
        <p v-if="notice.jobsKeep" data-field="jobs-keep">
          {{ t('settings.toolBuilds.notice.jobs') }}
        </p>
      </div>
      <FocusSafeButton
        v-if="lost.length > 0 && previous"
        class="build-notice__back"
        size="small"
        severity="secondary"
        outlined
        :label="t('settings.toolBuilds.notice.switchBack')"
        :aria-label="t('settings.toolBuilds.notice.switchBackTo', { version: previous.name })"
        :disabled="disabled"
        data-action="switch-back"
        @click="$emit('switchBack', previous.id)"
      />
    </div>
    <Button
      class="build-notice__close"
      size="small"
      severity="secondary"
      text
      :aria-label="t('settings.toolBuilds.notice.close')"
      data-action="close-notice"
      @click="$emit('close')"
    >
      <template #icon>
        <X :size="16" aria-hidden="true" />
      </template>
    </Button>
  </div>
</template>

<style scoped>
.build-notice {
  --rf-notice-color: var(--p-status-ok-color);

  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: var(--rf-space-2);
  align-items: start;
  padding: var(--rf-space-3) var(--rf-space-4);
  border: 1px solid var(--p-status-ok-border-color);
  border-radius: var(--rf-radius-md);
  background: var(--p-status-ok-background);
  color: var(--rf-color-text);
}

.build-notice--warn {
  --rf-notice-color: var(--p-status-warn-color);

  border-color: var(--p-status-warn-border-color);
  background: var(--p-status-warn-background);
}

.build-notice__icon {
  margin-top: 0.1em;
  color: var(--rf-notice-color);
}

.build-notice__body,
.build-notice__text {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  justify-items: start;
  gap: var(--rf-space-2);
  overflow-wrap: anywhere;
}

.build-notice__text p,
.build-notice__text ul {
  margin: 0;
}

.build-notice__text ul {
  padding-inline-start: var(--rf-space-4);
}

.build-notice__close {
  margin: calc(-1 * var(--rf-space-2)) calc(-1 * var(--rf-space-2)) 0 0;
}

.build-notice__headline {
  font-weight: var(--rf-font-weight-medium);
}
</style>
