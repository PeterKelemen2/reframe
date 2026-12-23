<script setup lang="ts">
import { Palette } from '@lucide/vue'
import Button from 'primevue/button'
import Popover from 'primevue/popover'
import { ref, useId, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

import AppearanceChoices from './AppearanceChoices.vue'
import { focusFirstIn } from './focus'

const { t } = useI18n()

const id = useId()
const popover = useTemplateRef<InstanceType<typeof Popover>>('popover')
const open = ref(false)

function shown(): void {
  open.value = true
  focusFirstIn(document.getElementById(`${id}-panel`))
}
</script>

<template>
  <Button
    class="theme-switch__button"
    text
    severity="secondary"
    :label="t('shell.theme.button')"
    icon-pos="top"
    aria-haspopup="dialog"
    :aria-expanded="open"
    :aria-controls="open ? `${id}-panel` : undefined"
    @click="popover?.toggle($event)"
  >
    <template #icon>
      <Palette :size="20" aria-hidden="true" />
    </template>
  </Button>
  <Popover ref="popover" @show="shown" @hide="open = false">
    <div
      :id="`${id}-panel`"
      class="theme-switch"
      role="dialog"
      :aria-label="t('shell.theme.title')"
    >
      <AppearanceChoices />
    </div>
  </Popover>
</template>

<style scoped>
/* Labelled under its icon like the rail's views: an icon alone was the one item without a name
   on screen. */
.theme-switch__button {
  align-self: stretch;
  gap: 0.2rem;
  padding: 0.5625rem 0 0.4375rem;
  border-radius: var(--rf-radius-lg);
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  line-height: var(--rf-line-height-tight);
}

.theme-switch__button :deep(.p-button-label) {
  font-weight: var(--rf-font-weight-normal);
}
</style>
