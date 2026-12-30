<script lang="ts">
/** The CSS variable with the phone bar's height while it is shown (toasts keep clear of it). */
export const NAV_BAR_HEIGHT = '--shell-nav-bar-height'
</script>

<script setup lang="ts">
import { CircleQuestionMark, Ellipsis, LogOut, Server } from '@lucide/vue'
import { useResizeObserver } from '@vueuse/core'
import Drawer from 'primevue/drawer'
import { computed, nextTick, onBeforeUnmount, ref, useId, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRoute } from 'vue-router'

import { useHelpStore } from '@/stores/help'

import AppearanceChoices from './AppearanceChoices.vue'
import ConnectionStatus from './ConnectionStatus.vue'
import { focusLost, focusNavigation, focusView } from './focus'
import { useNavigation, useSwitchServer } from './navigation'

/** The phone's navigation: the two main views in a bar at the bottom, the rest in a sheet. */
const { t } = useI18n()
const route = useRoute()
const help = useHelpStore()
const { items, settings, canLogout, loggingOut, logout } = useNavigation()
const { canSwitchServer, switchServer } = useSwitchServer()
const id = useId()

const main = computed(() => items.value.slice(0, 2))
const others = computed(() => [...items.value.slice(2), settings.value])
const inMore = computed(() => others.value.some((item) => item.name === route.name))

const root = useTemplateRef<HTMLElement>('root')
const more = useTemplateRef<HTMLButtonElement>('more')
const open = ref(false)

/** The sheet closes because a view was chosen in it. */
let followed = false

// The leaving sheet holds the focus until here, so the navigation to the view moved none.
function closed(): void {
  if (focusLost() && !(followed && focusView())) more.value?.focus()
  followed = false
}

function follow(): void {
  followed = true
  open.value = false
}

function chooseServer(): void {
  open.value = false
  void switchServer()
}

async function showHelp(): Promise<void> {
  open.value = false
  await nextTick()
  // Help gives the focus back to what had it when it opened: the sheet's item is gone by then.
  more.value?.focus()
  help.show()
}

useResizeObserver(root, ([entry]) => {
  const height = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.contentRect.height ?? 0
  document.documentElement.style.setProperty(NAV_BAR_HEIGHT, `${Math.ceil(height)}px`)
})
onBeforeUnmount(() => {
  document.documentElement.style.removeProperty(NAV_BAR_HEIGHT)
  // The window became wide: the rail takes the bar's place, and the open sheet goes with the bar.
  if (!open.value) return
  void nextTick(() => {
    if (focusLost()) focusNavigation()
  })
})
</script>

<template>
  <nav ref="root" class="nav-bar" :aria-label="t('shell.nav.label')">
    <ConnectionStatus bar />
    <ul class="nav-bar__items">
      <li v-for="item in main" :key="item.name">
        <RouterLink :to="item.to" class="nav-bar__item" :data-view="item.name">
          <component :is="item.icon" :size="20" aria-hidden="true" />
          {{ item.label }}
        </RouterLink>
      </li>
      <li>
        <button
          ref="more"
          type="button"
          class="nav-bar__item"
          data-action="more"
          aria-haspopup="dialog"
          :aria-expanded="open"
          :aria-current="inMore || undefined"
          @click="open = true"
        >
          <Ellipsis :size="20" aria-hidden="true" />
          {{ t('shell.nav.more') }}
        </button>
      </li>
    </ul>
    <Drawer
      v-model:visible="open"
      position="bottom"
      class="nav-sheet"
      :pt="{ root: { 'aria-labelledby': `${id}-title` } }"
      @after-hide="closed"
    >
      <template #header>
        <h2 :id="`${id}-title`" class="nav-sheet__title">{{ t('shell.nav.more') }}</h2>
      </template>
      <ul class="nav-sheet__items">
        <li v-for="item in others" :key="item.name">
          <RouterLink :to="item.to" class="nav-sheet__item" :data-view="item.name" @click="follow">
            <component :is="item.icon" :size="20" aria-hidden="true" />
            {{ item.label }}
          </RouterLink>
        </li>
        <li>
          <button type="button" class="nav-sheet__item" data-action="help" @click="showHelp">
            <CircleQuestionMark :size="20" aria-hidden="true" />
            {{ t('help.title') }}
          </button>
        </li>
        <li v-if="canSwitchServer">
          <button
            type="button"
            class="nav-sheet__item"
            data-action="switch-server"
            @click="chooseServer"
          >
            <Server :size="20" aria-hidden="true" />
            {{ t('shell.nav.switchServer') }}
          </button>
        </li>
      </ul>
      <section class="nav-sheet__appearance" :aria-labelledby="`${id}-appearance`">
        <h3 :id="`${id}-appearance`" class="nav-sheet__heading">{{ t('shell.theme.title') }}</h3>
        <AppearanceChoices />
      </section>
      <button
        v-if="canLogout"
        type="button"
        class="nav-sheet__item nav-sheet__logout"
        data-action="logout"
        :disabled="loggingOut"
        @click="logout"
      >
        <LogOut :size="20" aria-hidden="true" />
        {{ t('shell.nav.logout') }}
      </button>
    </Drawer>
  </nav>
</template>

<style scoped>
.nav-bar {
  flex: none;
  padding-inline: var(--rf-safe-left) var(--rf-safe-right);
  padding-bottom: var(--rf-safe-bar);
  border-top: 1px solid var(--rf-color-border);
  background: var(--rf-color-surface);
}

.nav-bar__items {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.125rem;
  max-width: 30rem;
  margin: 0 auto;
  padding: 0.25rem;
  list-style: none;
}

.nav-bar__item {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  width: 100%;
  min-height: max(3rem, var(--rf-touch-target));
  padding: 0.25rem;
  border: 0;
  border-radius: var(--rf-radius-lg);
  background: none;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-xs);
  line-height: var(--rf-line-height-tight);
  text-decoration: none;
  cursor: pointer;
}

/* A phone on its side has no height to give away: the icon goes beside its label. */
@media (height < 30rem) {
  .nav-bar__item {
    flex-direction: row;
    gap: var(--rf-space-2);
    min-height: max(2.25rem, var(--rf-touch-target));
  }
}

/* Not on a touch screen: the last tapped item would stay marked beside the current one. */
@media (hover: hover) {
  .nav-bar__item:hover {
    background: var(--rf-color-surface-hover);
    color: var(--rf-color-text);
  }
}

.nav-bar__item[aria-current] {
  background: var(--p-highlight-background);
  color: var(--p-highlight-color);
  font-weight: var(--rf-font-weight-medium);
}

.nav-sheet__title {
  margin: 0;
  font-size: var(--rf-text-heading);
  line-height: var(--rf-line-height-tight);
}

.nav-sheet__heading {
  margin: 0 0 var(--rf-space-2);
  font-size: var(--rf-text-subheading);
}

.nav-sheet__items {
  display: grid;
  gap: 0.125rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.nav-sheet__item {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: var(--rf-space-3);
  width: 100%;
  min-height: max(2.5rem, var(--rf-touch-target));
  padding: var(--rf-space-2) var(--rf-space-3);
  border: 0;
  border-radius: var(--rf-radius-md);
  background: none;
  color: var(--rf-color-text);
  text-align: start;
  text-decoration: none;
  cursor: pointer;
}

@media (hover: hover) {
  .nav-sheet__item:hover {
    background: var(--rf-color-surface-hover);
  }
}

.nav-sheet__item[aria-current='page'] {
  background: var(--p-highlight-background);
  color: var(--p-highlight-color);
  font-weight: var(--rf-font-weight-medium);
}

.nav-sheet__appearance,
.nav-sheet__logout {
  margin-top: var(--rf-space-4);
}

.nav-sheet__appearance {
  padding: var(--rf-space-4) var(--rf-space-3) 0;
  border-top: 1px solid var(--rf-color-border);
}

/* Forced colours drop the item's tint: a ring in the system's selection colour marks it. */
@media (forced-colors: active) {
  .nav-bar__item[aria-current],
  .nav-sheet__item[aria-current='page'] {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
}
</style>

<!-- Not scoped: PrimeVue sets the drawer's height and padding. -->
<style>
.p-drawer-bottom .nav-sheet.p-drawer {
  height: auto;
  max-height: calc(100dvh - var(--rf-safe-top) - 1rem);
  padding-inline: var(--rf-safe-left) var(--rf-safe-right);
  /* PrimeVue sets the top's width only: the others would have the browser's 3 px. */
  border-width: 1px 1px 0;
  border-start-start-radius: var(--rf-radius-lg);
  border-start-end-radius: var(--rf-radius-lg);
}

.nav-sheet .p-drawer-header {
  padding: var(--rf-space-3) var(--rf-space-4);
}

.nav-sheet .p-drawer-content {
  padding: 0 var(--rf-space-2) calc(var(--rf-space-4) + var(--rf-safe-bottom));
}
</style>
