<script setup lang="ts">
import { Maximize2, PanelRightClose, PanelRightOpen, PictureInPicture2 } from '@lucide/vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import { computed, onScopeDispose, provide, ref, useId, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { vTooltip } from '@/components/base/tooltip'
import PreviewClip from '@/components/clip/PreviewClip.vue'
import type { EditorTabId } from '@/components/editor/tabs/registry'
import FrameViewer from '@/components/media/FrameViewer.vue'
import { TURNED } from '@/components/media/turned'
import ProgrammeStrip from '@/components/strip/ProgrammeStrip.vue'
import { useLandscape } from '@/composables/useLandscape'
import { useInView } from '@/composables/useInView'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { platform } from '@/platform'
import { useEditorStore } from '@/stores/editor'
import { pictureKey, usePreviewStore, type ViewMode } from '@/stores/preview'
import { useToastStore } from '@/stores/toasts'
import { useUiStore } from '@/stores/ui'

import { useKeptScroll } from './keptScroll'
import { shareWithPreviewWindow, stepOnArrowKeys } from './previewWindow'

const collapsed = defineModel<boolean>('collapsed', { required: true })

const { t } = useI18n()
const contentId = useId()
const preview = usePreviewStore()
const ui = useUiStore()
const editor = useEditorStore()
const phone = usePhoneLayout()
const toasts = useToastStore()
// Only the desktop app has a preview window to share with.
const { detached } = platform.desktop === null ? { detached: ref(false) } : shareWithPreviewWindow()
/** The browser's large preview: a modal on this page, with the same stores. */
const enlarged = ref(false)
watch(
  () => preview.sourceId,
  (id) => {
    if (id === null) enlarged.value = false
  },
)

const { turned, enter: enterLandscape, leave: leaveLandscape } = useLandscape(enlarged)

provide(
  TURNED,
  computed(() => phone.value && turned.value),
)

function enlarge(): void {
  enlarged.value = true
  if (phone.value) void enterLandscape()
}
watch(enlarged, (open) => {
  if (!open) void leaveLandscape()
})

/** The large preview on a phone, on its side and clear of a notch and the home bar. */
const wholeScreen = computed(() => ({
  width: turned.value ? '100dvh' : '100vw',
  height: turned.value ? '100vw' : '100dvh',
  maxWidth: 'none',
  maxHeight: 'none',
  flex: 'none',
  margin: '0',
  // Apart from `transform`, which PrimeVue animates.
  rotate: turned.value ? '90deg' : undefined,
  '--preview-top': turned.value ? 'var(--rf-safe-right)' : 'var(--rf-safe-top)',
  '--preview-right': turned.value ? 'var(--rf-safe-bottom)' : 'var(--rf-safe-right)',
  '--preview-bottom': turned.value ? 'var(--rf-safe-left)' : 'var(--rf-safe-bottom)',
  '--preview-left': turned.value ? 'var(--rf-safe-top)' : 'var(--rf-safe-left)',
  padding: 'var(--preview-top) var(--preview-right) var(--preview-bottom) var(--preview-left)',
  border: '0',
  borderRadius: '0',
}))

/** The view a tab shows; on the other tabs the panel shows the view the user chose. */
const TAB_VIEWS: Partial<Record<EditorTabId, ViewMode>> = { dimensions: 'source', filters: 'split' }
const chosen = ref<ViewMode>(preview.viewMode)

watch(
  () => preview.viewMode,
  (mode) => {
    if (TAB_VIEWS[ui.activeTab] === undefined) chosen.value = mode
  },
)
watch(
  () => ui.activeTab,
  (tab) => {
    preview.viewMode = TAB_VIEWS[tab] ?? chosen.value
  },
  { immediate: true },
)

const shown = computed(() => (phone.value ? ui.part === 'preview' : !collapsed.value))
/**
 * A preview that another part, or a turn of the phone, hides keeps its output frame and a render
 * on its way, until what the frame is made of changes: a hidden preview renders nothing new.
 */
const live = ref(shown.value)
const inView = useInView()
watch([shown, phone], ([now, isPhone], [, wasPhone]) => {
  if (now) live.value = true
  else if (!isPhone && !wasPhone) live.value = false
})
// Synchronous: the preview store must not ask for the changed frame first.
watch(
  [
    () => (editor.job === null ? null : pictureKey(editor.job)),
    () => preview.current?.key,
    () => preview.viewMode,
  ],
  () => {
    if (!shown.value) live.value = false
  },
  { flush: 'sync' },
)

// While detached, the preview window asks for the output frames; the large preview does too.
watch(
  () => inView.value && ((live.value && !detached.value) || enlarged.value),
  (open) => {
    preview.panelOpen = open
  },
  { immediate: true, flush: 'sync' },
)
onScopeDispose(() => {
  preview.panelOpen = false
})

const content = useTemplateRef<HTMLElement>('content')
useKeptScroll(content)

/** Opens the preview window on the shown file, or focuses it (an open one needs no file). */
async function openWindow(): Promise<void> {
  if (platform.desktop === null) return
  try {
    await platform.desktop.openPreviewWindow(preview.sourceId ?? '')
  } catch (error) {
    toasts.push({ severity: 'error', summary: t('window.preview.failed'), detail: String(error) })
  }
}
</script>

<template>
  <aside
    class="preview-panel"
    :class="{ 'preview-panel--collapsed': collapsed }"
    :aria-label="t('shell.preview.title')"
  >
    <div class="preview-panel__header">
      <h2 v-if="!collapsed" class="preview-panel__title">{{ t('shell.preview.title') }}</h2>
      <Button
        v-if="platform.desktop !== null && !collapsed"
        v-tooltip.left="t('window.preview.detach')"
        class="preview-panel__detach"
        text
        severity="secondary"
        :aria-label="t('window.preview.detach')"
        :disabled="preview.sourceId === null"
        data-action="detach"
        @click="openWindow"
      >
        <template #icon>
          <PictureInPicture2 :size="18" aria-hidden="true" />
        </template>
      </Button>
      <Button
        v-if="platform.desktop === null && !collapsed"
        v-tooltip.left="t('window.preview.enlarge')"
        class="preview-panel__detach"
        text
        severity="secondary"
        :aria-label="t('window.preview.enlarge')"
        :disabled="preview.sourceId === null"
        data-action="enlarge"
        @click="enlarge"
      >
        <template #icon>
          <Maximize2 :size="18" aria-hidden="true" />
        </template>
      </Button>
      <Button
        v-tooltip.left="collapsed ? t('shell.preview.show') : t('shell.preview.hide')"
        class="preview-panel__toggle"
        text
        severity="secondary"
        :label="collapsed ? t('shell.preview.title') : undefined"
        :aria-label="collapsed ? t('shell.preview.show') : t('shell.preview.hide')"
        :aria-expanded="!collapsed"
        :aria-controls="contentId"
        @click="collapsed = !collapsed"
      >
        <template #icon>
          <PanelRightOpen v-if="collapsed" :size="18" aria-hidden="true" />
          <PanelRightClose v-else :size="18" aria-hidden="true" />
        </template>
      </Button>
    </div>
    <div
      v-show="!collapsed"
      :id="contentId"
      ref="content"
      class="preview-panel__content"
      @keydown="stepOnArrowKeys"
    >
      <template v-if="detached || enlarged">
        <div v-if="detached" class="preview-panel__detached" data-state="detached">
          <p>{{ t('window.preview.detached') }}</p>
          <Button
            :label="t('window.preview.focus')"
            severity="secondary"
            size="small"
            data-action="focus-window"
            @click="openWindow"
          />
        </div>
        <p v-else class="preview-panel__detached" data-state="enlarged">
          {{ t('window.preview.enlarged') }}
        </p>
        <ProgrammeStrip v-if="!collapsed" />
      </template>
      <template v-else>
        <FrameViewer>
          <template #programme>
            <ProgrammeStrip v-if="!collapsed" />
          </template>
        </FrameViewer>
        <PreviewClip />
      </template>
    </div>
    <Dialog
      v-model:visible="enlarged"
      modal
      :maximizable="!phone"
      class="preview-dialog"
      :class="{ 'preview-dialog--beside': phone }"
      :data-turned="phone && turned ? '' : undefined"
      :header="t('shell.preview.title')"
      :style="phone ? wholeScreen : { width: 'min(100rem, calc(100vw - 2rem))' }"
      data-dialog="preview"
    >
      <div class="preview-dialog__content" @keydown="stepOnArrowKeys">
        <FrameViewer :beside="phone">
          <template #programme>
            <ProgrammeStrip passive :time-only="phone" />
          </template>
          <PreviewClip v-if="phone" />
        </FrameViewer>
        <PreviewClip v-if="!phone" />
      </div>
    </Dialog>
  </aside>
</template>

<style scoped>
.preview-panel {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  border-left: 1px solid var(--rf-color-border);
  background: var(--rf-color-booth);
}

.preview-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--rf-space-2);
  padding: var(--rf-space-3) var(--rf-space-2) 0 var(--rf-space-4);
}

.preview-panel--collapsed .preview-panel__header {
  justify-content: center;
  padding-inline: 0;
}

/* The strip names what it opens: the label runs down it under the icon. */
.preview-panel--collapsed .preview-panel__toggle {
  gap: var(--rf-space-2);
  padding-block: var(--rf-space-3);
  writing-mode: vertical-rl;
}

.preview-panel__title {
  flex: 1;
  margin: 0;
  font-size: var(--rf-text-heading);
  font-weight: var(--rf-font-weight-bold);
  line-height: var(--rf-line-height-tight);
}

.preview-panel__detached {
  display: grid;
  justify-items: start;
  gap: var(--rf-space-2);
  color: var(--rf-color-text-muted);
}

.preview-panel__detached p {
  margin: 0;
}

.preview-dialog__content {
  display: grid;
  align-content: start;
  gap: var(--rf-space-3);
}

/* On a phone the picture has the height, and the viewer places the rest beside it. */
:root[data-layout='phone'] .preview-dialog__content {
  grid-template-rows: minmax(0, 1fr);
  height: 100%;
}

.preview-panel__content {
  display: grid;
  flex: 1;
  align-content: start;
  gap: var(--rf-space-4);
  overflow: auto;
  padding: var(--rf-space-3) var(--rf-space-4) var(--rf-space-4);
}

/* On a phone the switch says that this is the preview, and shows or hides it. */
:root[data-layout='phone'] .preview-panel {
  border-left: 0;
}

:root[data-layout='phone'] .preview-panel__toggle {
  display: none;
}

:root[data-layout='phone'] .preview-panel__detach {
  min-width: max(2.25rem, var(--rf-touch-target));
  min-height: max(2.25rem, var(--rf-touch-target));
}

:root[data-layout='phone'] .preview-panel__header {
  padding: var(--rf-space-1) var(--rf-space-1) 0 var(--rf-space-3);
}

:root[data-layout='phone'] .preview-panel__content {
  /* Less than the panel shows at once: a finger beside the picture still scrolls the panel. */
  --picture-height: 40dvh;
  --stage-height: 40dvh;

  padding: var(--rf-space-1) var(--rf-space-3) var(--rf-space-3);
}

/* A phone on its side has width to give away, not height: the header becomes a column. */
@container workspace (width >= 40rem) {
  :root[data-layout='phone'] .preview-panel {
    flex-direction: row-reverse;
  }

  :root[data-layout='phone'] .preview-panel__header {
    align-items: flex-start;
    padding-inline-start: 0;
  }

  :root[data-layout='phone'] .preview-panel__title {
    display: none;
  }

  :root[data-layout='phone'] .preview-panel__content {
    min-width: 0;
  }
}
</style>

<!-- Not scoped: PrimeVue's own parts of the dialog. -->
<style>
.preview-dialog--beside {
  --preview-side: clamp(13rem, 34%, 18rem);

  position: relative;
}

/* The title and the X stand over the column beside the picture. */
.preview-dialog--beside > .p-dialog-header {
  position: absolute;
  z-index: 1;
  top: var(--preview-top);
  right: var(--preview-right);
  box-sizing: border-box;
  width: var(--preview-side);
  height: 3rem;
  padding: 0 var(--rf-space-2) 0 0;
}

.preview-dialog--beside > .p-dialog-content {
  flex: 1;
  min-height: 0;
  padding: var(--rf-space-2);
  overflow: hidden;
}
</style>
