<script setup lang="ts">
import { LoaderCircle } from '@lucide/vue'
import Button from 'primevue/button'
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

import { focusLost } from '@/components/shell/focus'
import FocusSafeButton from '@/components/shell/FocusSafeButton'
import { platform } from '@/platform'
import { useHelpStore } from '@/stores/help'
import { type PushDevice, usePushStore } from '@/stores/push'
import { useToastStore } from '@/stores/toasts'

/** The phones that get the server's notifications. */
const { t, locale } = useI18n()
const push = usePushStore()
const help = useHelpStore()
const toasts = useToastStore()
const titleId = useId()
const noteId = useId()
const title = useTemplateRef<HTMLHeadingElement>('title')
const items = useTemplateRef<HTMLUListElement>('items')

const devices = computed(() => push.list?.devices ?? [])
const testing = ref(new Set<string>())
const removing = ref(new Set<string>())

function when(value: string): string {
  const at = new Date(value)
  if (Number.isNaN(at.getTime())) return ''
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    at,
  )
}

function lastResult({ last_result: result }: PushDevice): string {
  if (!result) return t('push.list.never')
  return result.ok
    ? t('push.list.sent', { date: when(result.at) })
    : t('push.list.failed', { date: when(result.at), problem: result.problem ?? '' })
}

const indexOf = (id: string): number => devices.value.findIndex((device) => device.id === id)

/** A row that has gone takes the focus with it: the one in its place takes it over. */
async function refocus(at: number): Promise<void> {
  await nextTick()
  if (!focusLost()) return
  const buttons = items.value?.querySelectorAll<HTMLElement>('[data-action="phone-remove"]') ?? []
  buttons[Math.min(at, buttons.length - 1)]?.focus()
  if (focusLost()) title.value?.focus()
}

async function sendTest(id: string): Promise<void> {
  const at = indexOf(id)
  testing.value.add(id)
  const failed = await push.sendTest(id)
  testing.value.delete(id)
  if (failed !== null) {
    toasts.push({
      severity: 'error',
      summary: t('push.list.testFailed'),
      detail: failed,
      life: 10_000,
    })
  }
  // The server drops a phone that the push service no longer knows.
  if (indexOf(id) < 0) await refocus(at)
}

async function remove(id: string): Promise<void> {
  const at = indexOf(id)
  removing.value.add(id)
  await push.remove(id)
  removing.value.delete(id)
  if (indexOf(id) < 0) await refocus(at)
}

function lostPhone(): void {
  help.showAt({ page: 'deployment', anchor: 'a-lost-phone' })
}
</script>

<template>
  <section class="phone-list" :aria-labelledby="titleId" data-field="phones">
    <h3 :id="titleId" ref="title" class="phone-list__title" tabindex="-1">
      {{ t('push.list.title') }}
    </h3>
    <p v-if="push.listError !== null" class="phone-list__error" role="alert">
      {{ push.listError }}
    </p>
    <p v-if="push.list === null && push.listError === null" class="phone-list__note" role="status">
      {{ t('push.list.loading') }}
    </p>
    <p v-else-if="push.list !== null && devices.length === 0" class="phone-list__note">
      {{ t('push.list.empty') }}
      <template v-if="!platform.app?.has('push')">{{ t('push.list.emptyHint') }}</template>
    </p>
    <template v-if="devices.length > 0">
      <p :id="noteId" class="phone-list__note">{{ t('push.list.removeNote') }}</p>
      <Button
        class="phone-list__help"
        link
        :label="t('push.list.lostPhone')"
        data-action="lost-phone"
        @click="lostPhone"
      />
      <ul ref="items" class="phone-list__items">
        <li v-for="device in devices" :key="device.id" class="phone-list__item" data-phone>
          <div class="phone-list__about">
            <strong class="phone-list__name">{{ device.name }}</strong>
            <span class="phone-list__note">
              {{ t('push.list.added', { date: when(device.created_at) }) }}
            </span>
            <span
              class="phone-list__note"
              :class="{ 'phone-list__error': device.last_result?.ok === false }"
              data-field="last-result"
            >
              {{ lastResult(device) }}
            </span>
          </div>
          <div class="phone-list__actions">
            <FocusSafeButton
              severity="secondary"
              size="small"
              :label="t('push.list.test')"
              :aria-label="t('push.list.testOf', { name: device.name })"
              :disabled="testing.has(device.id)"
              :aria-busy="testing.has(device.id) || undefined"
              data-action="phone-test"
              @click="sendTest(device.id)"
            >
              <template v-if="testing.has(device.id)" #icon>
                <LoaderCircle class="phone-list__spin" :size="16" aria-hidden="true" />
              </template>
            </FocusSafeButton>
            <FocusSafeButton
              severity="danger"
              outlined
              size="small"
              :label="t('push.list.remove')"
              :aria-label="t('push.list.removeOf', { name: device.name })"
              :aria-describedby="noteId"
              :disabled="removing.has(device.id)"
              :aria-busy="removing.has(device.id) || undefined"
              data-action="phone-remove"
              @click="remove(device.id)"
            >
              <template v-if="removing.has(device.id)" #icon>
                <LoaderCircle class="phone-list__spin" :size="16" aria-hidden="true" />
              </template>
            </FocusSafeButton>
          </div>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.phone-list {
  display: grid;
  gap: var(--rf-space-2);
}

.phone-list__title {
  margin: 0;
  font-size: var(--rf-text-subheading);
  line-height: var(--rf-line-height-tight);
}

.phone-list__note {
  margin: 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.phone-list__error {
  margin: 0;
  color: var(--p-status-error-color);
  font-size: var(--rf-font-size-sm);
}

.phone-list__help {
  justify-self: start;
  padding: 0;
  font-size: var(--rf-font-size-sm);
}

.phone-list__items {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.phone-list__item {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--rf-space-2) var(--rf-space-4);
  padding: var(--rf-space-2) 0;
  border-top: 1px solid var(--rf-color-border);
}

.phone-list__about {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}

.phone-list__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--rf-space-2);
}

.phone-list__spin {
  animation: phone-list-spin 1s linear infinite;
}

@keyframes phone-list-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
