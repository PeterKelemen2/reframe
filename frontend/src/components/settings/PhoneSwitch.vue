<script setup lang="ts">
import Button from 'primevue/button'
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, nextTick, ref, useId, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import Field from '@/components/base/Field.vue'
import { platform } from '@/platform'
import { usePushStore } from '@/stores/push'

/** In the Android app: whether this phone gets the server's notifications, and through what. */
const { t } = useI18n()
const push = usePushStore()
const statusId = useId()
const wayHelpId = useId()

const on = computed(() => push.phone?.on === true)
const ways = computed(() => push.phone?.ways ?? [])
const chosen = ref<string | null>(null)
const way = computed(
  () =>
    [chosen.value, push.phone?.way].find((id) => ways.value.some((w) => w.id === id)) ??
    ways.value[0]?.id ??
    null,
)
const noService = computed(() => push.phone !== null && ways.value.length === 0)
const disabled = computed(
  () =>
    push.working !== null || push.leaving || push.phone === null || (!on.value && noService.value),
)
/** A disabled switch drops the focus to the page: a focused one only ignores the click. */
const focused = ref(false)

function wayName(id: string): string {
  return id === 'google' ? t('push.google') : (ways.value.find((w) => w.id === id)?.name ?? id)
}

const wayOptions = computed(() => ways.value.map(({ id }) => ({ id, label: wayName(id) })))

const problem = computed(() => {
  const found = push.problem
  if (push.working === 'on') return null
  if (found === null) return noService.value ? t('push.problem.no_service') : null
  if (found.kind === 'refused') return found.detail ?? ''
  // Another way that failed leaves the switch on, through the one before.
  const kind = found.kind === 'no_answer' && on.value ? 'no_answer_on' : found.kind
  return t(`push.problem.${kind}`, { way: wayName(found.way ?? way.value ?? '') })
})
const status = computed(() => {
  if (push.working === 'on') return t('push.waiting')
  if (problem.value !== null) return problem.value
  return push.phone === null ? t('push.checking') : ''
})

/**
 * The switch keeps the value of a click until the model changes, so the model takes it and then
 * goes back to what is true.
 */
const shown = ref(on.value)
watch(on, (value) => (shown.value = value))

async function toggle(value: boolean): Promise<void> {
  shown.value = value
  await nextTick()
  shown.value = on.value
  if (disabled.value) return
  if (!value) await push.turnOff()
  else if (way.value !== null) await push.turnOn(way.value)
}

async function choose(id: string): Promise<void> {
  chosen.value = id
  if (!on.value) return
  await push.turnOn(id)
  // The list shows the way in use, also after one that failed.
  chosen.value = null
}

function openSettings(): void {
  void platform.app?.push.openSettings()
}
</script>

<template>
  <div class="phone-switch">
    <Field :label="t('push.title')" :help="t('push.help')" :description="statusId">
      <template #default="{ id }">
        <ToggleSwitch
          :input-id="id"
          :model-value="shown"
          :disabled="disabled && !focused"
          :pt="{ input: { 'aria-disabled': disabled || undefined } }"
          data-field="phone-notifications"
          @focus="focused = true"
          @blur="focused = false"
          @update:model-value="toggle"
        />
      </template>
    </Field>
    <p
      :id="statusId"
      class="phone-switch__status"
      :class="{ 'phone-switch__status--problem': problem !== null }"
      role="status"
      data-field="phone-status"
    >
      {{ status }}
    </p>
    <Button
      v-if="push.problem?.kind === 'permission_blocked'"
      class="phone-switch__button"
      severity="secondary"
      :label="t('push.openSettings')"
      data-action="phone-settings"
      @click="openSettings"
    />
    <template v-if="ways.length > 1">
      <Field :label="t('push.way')" :description="wayHelpId">
        <template #default="{ id, labelId }">
          <Select
            :label-id="id"
            :ariaLabelledby="labelId"
            :model-value="way"
            :options="wayOptions"
            option-label="label"
            option-value="id"
            :disabled="push.working !== null || push.leaving"
            data-field="phone-way"
            @update:model-value="choose"
          />
        </template>
      </Field>
      <p :id="wayHelpId" class="phone-switch__note">{{ t('push.wayHelp') }}</p>
    </template>
  </div>
</template>

<style scoped>
.phone-switch {
  display: grid;
  gap: var(--rf-space-3);
}

/* Not PrimeVue's `p-disabled`, which also takes the focus ring away. */
.phone-switch :deep(.p-toggleswitch:has([aria-disabled='true']) .p-toggleswitch-slider) {
  background: var(--p-toggleswitch-disabled-background);
  cursor: default;
}

.phone-switch :deep(.p-toggleswitch:has([aria-disabled='true']) .p-toggleswitch-handle) {
  background: var(--p-toggleswitch-handle-disabled-background);
}

.phone-switch__status,
.phone-switch__note {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

/* The live region stays in the page while it is empty, so that its next text is announced. */
.phone-switch__status:empty {
  margin-top: calc(-1 * var(--rf-space-3));
}

.phone-switch__status--problem {
  color: var(--p-status-error-color);
}

.phone-switch__button {
  justify-self: start;
}
</style>
