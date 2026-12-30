<script setup lang="ts">
import { ArrowLeft, List } from '@lucide/vue'
import Button from 'primevue/button'
import Drawer from 'primevue/drawer'
import InputText from 'primevue/inputtext'
import { computed, nextTick, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { focusView, focusWorkspace } from '@/components/shell/focus'
import { platform } from '@/platform'
import { type HelpPlace, useHelpStore } from '@/stores/help'
import { useToastStore } from '@/stores/toasts'

import { type Help, loadHelp } from './content'
import type { HelpPage } from './types'

/** The user docs in a drawer over the open view. */
const { t } = useI18n()
const help = useHelpStore()
const toasts = useToastStore()

const content = shallowRef<Help | null>(null)
const failed = ref(false)
/** Only a narrow panel hides the page list. */
const listOpen = ref(false)
const version = __REFRAME_VERSION__
/** Pixels that stay free above a heading the panel jumps to. */
const SPACE_ABOVE = 16

const article = useTemplateRef<HTMLElement>('article')
const finder = useTemplateRef<HTMLElement>('finder')

const page = computed(() =>
  content.value?.pages.find((candidate) => candidate.id === help.place?.page),
)
const groups = computed(() => {
  const byTitle = new Map<string, HelpPage[]>()
  for (const candidate of content.value?.pages ?? []) {
    byTitle.set(candidate.group, [...(byTitle.get(candidate.group) ?? []), candidate])
  }
  return [...byTitle].map(([title, pages]) => ({ title, pages }))
})
const query = computed(() => help.query.trim())
const results = computed(() =>
  query.value === '' ? [] : (content.value?.search(query.value) ?? []),
)

async function load(): Promise<void> {
  failed.value = false
  try {
    const loaded = await loadHelp()
    content.value = loaded
    const [first] = loaded.pages
    if (help.place === null && first !== undefined) help.place = { page: first.id, anchor: '' }
  } catch (error) {
    console.error('the help could not be loaded', error)
    failed.value = true
  }
}

let opener: Element | null = null

function onOpen(): void {
  opener = document.activeElement
  listOpen.value = false
  if (content.value === null) void load()
}

async function onClose(): Promise<void> {
  await nextTick()
  if (opener instanceof HTMLElement && opener.isConnected && opener !== document.body) {
    opener.focus()
  } else if (!focusWorkspace()) {
    focusView()
  }
  opener = null
}

// Open from the start after a new sign-in: the store outlives the panel.
if (help.open) onOpen()
watch(
  () => help.open,
  (open) => {
    if (open) onOpen()
    else void onClose()
  },
  // Before the drawer takes the focus.
  { flush: 'sync' },
)

// The drawer renders its content anew each time it opens.
watch(article, (element) => {
  if (element === null) return
  if (help.toHeading) scrollToHeading(help.place?.anchor ?? '')
  else element.scrollTop = help.scroll
  help.toHeading = false
})

function onScroll(): void {
  if (article.value !== null) help.scroll = article.value.scrollTop
}

function headingOf(anchor: string): HTMLElement | null {
  const selector = anchor === '' ? 'h3' : `[data-anchor="${CSS.escape(anchor)}"]`
  return article.value?.querySelector<HTMLElement>(selector) ?? null
}

function scrollToHeading(anchor: string): void {
  const heading = headingOf(anchor)
  if (article.value === null || heading === null) return
  article.value.scrollTop = anchor === '' ? 0 : heading.offsetTop - SPACE_ABOVE
  heading.focus({ preventScroll: true })
}

async function goTo(place: HelpPlace): Promise<void> {
  help.goTo(place)
  listOpen.value = false
  await nextTick()
  scrollToHeading(place.anchor)
}

async function openResult(place: HelpPlace): Promise<void> {
  help.query = ''
  await goTo({ page: place.page, anchor: place.anchor })
}

async function back(): Promise<void> {
  help.back()
  const { scroll } = help
  await nextTick()
  if (article.value === null) return
  article.value.scrollTop = scroll
  // Without an earlier page the button is disabled, which would drop the focus.
  if (help.visited.length === 0) headingOf('')?.focus({ preventScroll: true })
}

async function openExternal(href: string): Promise<void> {
  try {
    await platform.openExternal(href)
  } catch (error) {
    console.error('platform.openExternal failed', error)
    toasts.push({ severity: 'error', summary: t('help.linkFailed'), path: href, life: 10_000 })
  }
}

function onLink(event: MouseEvent): void {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (link === null) return
  event.preventDefault()
  const { helpPage, helpAnchor = '' } = link.dataset
  if (helpPage !== undefined) void goTo({ page: helpPage, anchor: helpAnchor })
  else void openExternal(link.href)
}

function clearQuery(event: KeyboardEvent): void {
  if (help.query === '') return
  // The drawer closes on an Escape that reaches the document.
  event.stopPropagation()
  event.preventDefault()
  help.query = ''
}

function onEnter(): void {
  const first = results.value[0]
  if (first !== undefined) void openResult(first)
}

/** The arrow keys go from the search field through its results and back. */
function moveInResults(event: KeyboardEvent, step: 1 | -1): void {
  if (finder.value === null || results.value.length === 0) return
  const stops = [...finder.value.querySelectorAll<HTMLElement>('input, .help-panel__result')]
  const at = stops.indexOf(document.activeElement as HTMLElement)
  if (at === -1) return
  event.preventDefault()
  stops[at + step]?.focus()
}

function onVisible(visible: boolean): void {
  if (!visible) help.close()
}
</script>

<template>
  <Drawer
    :visible="help.open"
    position="right"
    class="help-panel"
    :pt="{ root: { 'aria-labelledby': 'help-panel-title' } }"
    @update:visible="onVisible"
  >
    <template #header>
      <div class="help-panel__header">
        <h2 id="help-panel-title" class="help-panel__title">{{ t('help.title') }}</h2>
        <span class="help-panel__version">{{ t('help.version', { version }) }}</span>
      </div>
    </template>
    <div class="help-panel__body" :class="{ 'help-panel__body--list': listOpen }">
      <div
        ref="finder"
        class="help-panel__finder"
        @keydown.down="moveInResults($event, 1)"
        @keydown.up="moveInResults($event, -1)"
      >
        <InputText
          :model-value="help.query"
          type="search"
          autofocus
          fluid
          :placeholder="t('help.search')"
          :aria-label="t('help.search')"
          @update:model-value="help.query = $event ?? ''"
          @keydown.esc="clearQuery"
          @keydown.enter="onEnter"
        />
        <div class="help-panel__tools">
          <Button
            size="small"
            severity="secondary"
            data-action="back"
            :label="t('help.back')"
            :disabled="help.visited.length === 0"
            @click="back"
          >
            <template #icon><ArrowLeft :size="16" aria-hidden="true" /></template>
          </Button>
          <Button
            class="help-panel__list-button"
            size="small"
            severity="secondary"
            data-action="pages"
            :label="t('help.pages')"
            :aria-expanded="listOpen"
            @click="listOpen = !listOpen"
          >
            <template #icon><List :size="16" aria-hidden="true" /></template>
          </Button>
        </div>
        <p class="rf-sr-only" role="status">
          {{ query === '' || content === null ? '' : t('help.results', results.length) }}
        </p>
        <template v-if="content !== null && query !== ''">
          <p v-if="results.length === 0" class="help-panel__note" data-state="no-results">
            {{ t('help.noResults', { query }) }}
          </p>
          <ul v-else class="help-panel__results">
            <li v-for="result in results" :key="result.id">
              <button type="button" class="help-panel__result" @click="openResult(result)">
                <span class="help-panel__result-heading">{{ result.heading || result.title }}</span>
                <span v-if="result.heading" class="help-panel__result-page">{{
                  result.title
                }}</span>
                <span class="help-panel__result-text">{{ result.excerpt }}</span>
              </button>
            </li>
          </ul>
        </template>
        <nav v-else class="help-panel__pages" :aria-label="t('help.pages')">
          <template v-for="group in groups" :key="group.title">
            <p class="help-panel__group">{{ group.title }}</p>
            <ul class="help-panel__list">
              <li v-for="item in group.pages" :key="item.id">
                <button
                  type="button"
                  class="help-panel__page"
                  :data-page="item.id"
                  :aria-current="item.id === page?.id ? 'page' : undefined"
                  @click="goTo({ page: item.id, anchor: '' })"
                >
                  {{ item.title }}
                </button>
              </li>
            </ul>
          </template>
        </nav>
      </div>
      <div v-if="failed" class="help-panel__failed" role="alert">
        <p>{{ t('help.failed') }}</p>
        <Button severity="secondary" :label="t('help.retry')" @click="load" />
      </div>
      <p v-else-if="page === undefined" class="help-panel__note">{{ t('help.loading') }}</p>
      <!-- The build renders the pages from the repository's own files, with raw HTML off. -->
      <article
        v-else
        ref="article"
        class="help-panel__article"
        tabindex="0"
        :aria-label="page.title"
        @scroll.passive="onScroll"
        @click="onLink"
        v-html="page.html"
      />
    </div>
  </Drawer>
</template>

<!-- Not scoped: the page's HTML has no scope attribute, and PrimeVue sets the drawer's width. -->
<style>
.p-drawer-right .help-panel.p-drawer {
  width: clamp(70vw, 75rem, 80vw);
  padding: var(--rf-safe-top) var(--rf-safe-right) var(--rf-safe-bottom) 0;
  border-width: 0;
  border-inline-start-width: 1px;
}

@media (width < 768px) {
  .p-drawer-right .help-panel.p-drawer {
    width: 100vw;
  }
}

/* On a phone, also on its side, Help has the whole screen, over the bar at the bottom. */
:root[data-layout='phone'] .p-drawer-right .help-panel.p-drawer {
  width: 100vw;
  height: 100dvh;
  padding: 0;
  border-width: 0;
}

:root[data-layout='phone'] .help-panel .p-drawer-header {
  padding: calc(var(--rf-space-3) + var(--rf-safe-top))
    calc(var(--rf-space-3) + var(--rf-safe-right)) var(--rf-space-3)
    calc(var(--rf-space-4) + var(--rf-safe-left));
}

:root[data-layout='phone'] .help-panel .p-drawer-content {
  padding: 0 var(--rf-safe-right) var(--rf-safe-bottom) var(--rf-safe-left);
}

/* A table with long words is wider than a phone: it scrolls in a box of its own, not the page. */
:root[data-layout='phone'] .help-panel__article > table {
  display: block;
  overflow-x: auto;
}

.help-panel .p-drawer-content {
  container-type: inline-size;
  flex: 1 1 0;
  min-height: 0;
  padding: 0;
  overflow: hidden;
}

.help-panel__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--rf-space-1) var(--rf-space-3);
}

.help-panel__title {
  margin: 0;
  font-size: var(--rf-text-heading);
  line-height: var(--rf-line-height-tight);
}

.help-panel__version,
.help-panel__note {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.help-panel__body {
  display: grid;
  grid-template-columns: 18rem minmax(0, 1fr);
  height: 100%;
  border-top: 1px solid var(--rf-color-border);
}

.help-panel__finder {
  display: flex;
  flex-direction: column;
  gap: var(--rf-space-3);
  min-height: 0;
  overflow-y: auto;
  padding: var(--rf-space-4);
  border-inline-end: 1px solid var(--rf-color-border);
}

.help-panel__tools {
  display: flex;
  gap: var(--rf-space-2);
}

.help-panel__list-button.p-button {
  display: none;
}

.help-panel__note,
.help-panel__group {
  margin: 0;
}

.help-panel__body > .help-panel__note,
.help-panel__failed {
  padding: var(--rf-space-5);
}

.help-panel__group {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-text-label);
  font-weight: var(--rf-font-weight-bold);
}

.help-panel__list,
.help-panel__results {
  display: grid;
  gap: 0.125rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.help-panel__page,
.help-panel__result {
  display: block;
  width: 100%;
  padding: var(--rf-space-2);
  border: 0;
  border-radius: var(--rf-radius-md);
  background: none;
  color: var(--rf-color-text);
  text-align: start;
  overflow-wrap: anywhere;
  cursor: pointer;
}

@media (hover: hover) {
  .help-panel__page:hover,
  .help-panel__result:hover {
    background: var(--rf-color-surface-hover);
  }
}

.help-panel__page[aria-current='page'] {
  background: var(--p-highlight-background);
  color: var(--p-highlight-color);
  font-weight: var(--rf-font-weight-medium);
}

.help-panel__result > span {
  display: block;
}

.help-panel__result-heading {
  font-weight: var(--rf-font-weight-medium);
}

.help-panel__result-page,
.help-panel__result-text {
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}

.help-panel__article {
  position: relative;
  min-width: 0;
  overflow-y: auto;
  padding: var(--rf-space-5) var(--rf-space-6) var(--rf-space-6);
}

.help-panel__article:focus-visible {
  outline-offset: calc(-1 * var(--p-focus-ring-width));
}

/* A readable line, whatever the panel's width. */
.help-panel__article > * {
  max-width: 46rem;
}

.help-panel__article :is(h3, h4, h5, h6) {
  margin: var(--rf-space-5) 0 var(--rf-space-2);
  line-height: var(--rf-line-height-tight);
}

.help-panel__article h3 {
  margin-top: 0;
  font-size: var(--rf-text-title);
}

.help-panel__article h4 {
  font-size: var(--rf-text-heading);
}

.help-panel__article :is(h5, h6) {
  font-size: var(--rf-text-subheading);
}

.help-panel__article :is(p, ul, ol, pre, table) {
  margin: 0 0 var(--rf-space-3);
}

.help-panel__article :is(ul, ol) {
  padding-inline-start: 1.5rem;
}

.help-panel__article li {
  margin-bottom: var(--rf-space-2);
}

.help-panel__article :is(p, li, td code, th code) {
  overflow-wrap: anywhere;
}

/* `anywhere` would let a column shrink to one letter beside a column of long text. */
.help-panel__article :is(td, th) {
  overflow-wrap: break-word;
}

.help-panel__article code {
  font-size: 0.9em;
}

/* Long lines wrap: a box that scrolls sideways would be a Tab stop of its own. */
.help-panel__article pre {
  padding: var(--rf-space-3);
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-md);
  background: var(--rf-color-bg);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.help-panel__article > table {
  max-width: 60rem;
  border-collapse: collapse;
}

.help-panel__article :is(th, td) {
  padding: var(--rf-space-2) var(--rf-space-3);
  border: 1px solid var(--rf-color-border);
  text-align: start;
  vertical-align: top;
}

.help-panel__article img {
  max-width: 100%;
  height: auto;
}

@container (width >= 45rem) {
  .help-panel__labels :is(th, td):first-child {
    white-space: nowrap;
  }
}

@container (width < 60rem) {
  .help-panel__article :is(th, td) {
    padding: var(--rf-space-1) var(--rf-space-2);
  }
}

@container (width < 45rem) {
  .help-panel__body {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-columns: minmax(0, 1fr);
  }

  .help-panel__finder {
    max-height: 60dvh;
    border-inline-end: 0;
    border-bottom: 1px solid var(--rf-color-border);
  }

  .help-panel__list-button.p-button {
    display: inline-flex;
  }

  .help-panel__body:not(.help-panel__body--list) .help-panel__pages {
    display: none;
  }

  .help-panel__article {
    padding: var(--rf-space-4);
  }
}

@media (pointer: coarse) {
  .help-panel__page,
  .help-panel__result {
    min-height: var(--rf-touch-target);
  }

  /* A table's link to a page is not part of a sentence: its whole cell follows it. */
  .help-panel__article td:has(> a:only-child) {
    position: relative;
    height: var(--rf-touch-target);
    vertical-align: middle;
  }

  .help-panel__article td > a:only-child::after {
    position: absolute;
    inset: 0;
    content: '';
  }
}
</style>
