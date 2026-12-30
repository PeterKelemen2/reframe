<script setup lang="ts">
import ToggleSwitch from 'primevue/toggleswitch'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import Field from '@/components/base/Field.vue'
import Section from '@/components/base/Section.vue'
import { whenDoneHost } from '@/components/queue/whenDone'
import { useSystemStore } from '@/stores/system'

import PhonesSettings from './PhonesSettings.vue'
import { useSetting, useSettingsLocked } from './useSetting'

const { t } = useI18n()
const system = useSystemStore()
const locked = useSettingsLocked()

const jobs = useSetting<boolean>('/queue/notifications')

// The desktop app's server refuses the phones' routes; before it answers, this may be that one.
const phones = computed(() => system.info !== null && whenDoneHost(system.info) !== 'desktop')
</script>

<template>
  <Section :title="t('settings.notifications.title')">
    <div class="notifications-section__fields">
      <Field
        :label="t('settings.notifications.jobs')"
        :help="t('settings.notifications.jobsHelp')"
        :issues="jobs.issues.value"
      >
        <template #default="{ id }">
          <ToggleSwitch
            :input-id="id"
            :model-value="jobs.value.value ?? true"
            :disabled="locked"
            data-field="notifications"
            @update:model-value="jobs.save($event)"
          />
        </template>
      </Field>
      <PhonesSettings v-if="phones" />
    </div>
  </Section>
</template>

<style scoped>
.notifications-section__fields {
  display: grid;
  gap: var(--rf-space-3);
}
</style>
