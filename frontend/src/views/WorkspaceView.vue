<script setup lang="ts">
import { FolderOpen } from '@lucide/vue'
import { useLocalStorage } from '@vueuse/core'
import { computed, nextTick, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { vTooltip } from '@/components/base/tooltip'
import FileOnlyNote from '@/components/batch/FileOnlyNote.vue'
import GroupBanner from '@/components/batch/GroupBanner.vue'
import ScopeChangeDialog from '@/components/batch/ScopeChangeDialog.vue'
import { EDITOR_TABS } from '@/components/editor/tabs/registry'
import MatrixDialog from '@/components/matrix/MatrixDialog.vue'
import PresetPicker from '@/components/presets/PresetPicker.vue'
import RangeSelector from '@/components/range/RangeSelector.vue'
import EditorTabs from '@/components/shell/EditorTabs.vue'
import { useFirstRun } from '@/components/shell/firstRun'
import FirstRunScreen from '@/components/shell/FirstRunScreen.vue'
import { focusLost, focusWorkspace } from '@/components/shell/focus'
import { fileName, formatDuration } from '@/components/shell/format'
import { episodeIdentity } from '@/components/shell/identity'
import PreviewPanel from '@/components/shell/PreviewPanel.vue'
import StatusBar from '@/components/shell/StatusBar.vue'
import WorkspaceParts from '@/components/shell/WorkspaceParts.vue'
import UndoButtons from '@/components/shell/UndoButtons.vue'
import SourcesPanel from '@/components/sources/SourcesPanel.vue'
import ProgrammeStrip from '@/components/strip/ProgrammeStrip.vue'
import { usePhoneLayout } from '@/composables/usePhoneLayout'
import { useValidation } from '@/composables/useValidation'
import { isTextField } from '@/editor/focus'
import { platform } from '@/platform'
import { useCropStore } from '@/stores/crop'
import { useEditorStore } from '@/stores/editor'
import { useSourcesStore } from '@/stores/sources'
import { useUiStore, WORKSPACE_PARTS, type WorkspacePart } from '@/stores/ui'

const { t } = useI18n()
const sources = useSourcesStore()
const editor = useEditorStore()
const ui = useUiStore()
const phone = usePhoneLayout()
const { shown: firstRunShown } = useFirstRun()

useValidation()
// Detects the crop of a job opened in automatic or conservative mode, whichever tab is shown.
useCropStore()

// One choice for the tabs that work on the picture, one for the others: the preview takes room
// that the track tables need and shows nothing that changes there.
const previewHiddenOnPicture = useLocalStorage('reframe.workspace.previewHidden', false, {
  writeDefaults: false,
})
const previewHiddenElsewhere = useLocalStorage('reframe.workspace.previewHiddenElsewhere', true, {
  writeDefaults: false,
})
const pictureTab = computed(
  () => EDITOR_TABS.find((tab) => tab.id === ui.activeTab)?.picture ?? true,
)
const previewCollapsed = computed({
  // A phone shows the whole preview in its own part.
  get: () =>
    !phone.value && (pictureTab.value ? previewHiddenOnPicture : previewHiddenElsewhere).value,
  set: (hidden: boolean) => {
    if (pictureTab.value) previewHiddenOnPicture.value = hidden
    else previewHiddenElsewhere.value = hidden
  },
})

// The lanes repeat the track lists; on Tags, and on Chapters without source chapters, the strip
// adds nothing to the tab.
const stripFoldedAtFirst = computed(
  () =>
    ui.activeTab === 'tags' ||
    (ui.activeTab === 'chapters' && (sources.active?.source?.chapters?.length ?? 0) === 0),
)

const name = computed(() => (sources.active ? fileName(sources.active.path) : null))
/** The parsed episode (`Anime Show · S01E01 · Pilot`) once a draft or the group's row has it. */
const identity = computed(() => {
  const path = sources.active?.path
  if (path === undefined) return null
  const draft = editor.draft?.job.source.path === path ? editor.draft : null
  const row = editor.resolution?.rows?.find((found) => found.path === path)
  return episodeIdentity(draft?.naming?.fields ?? row?.naming?.fields)
})
const title = computed(() => identity.value ?? name.value)
/**
 * The source's length, where the range beside it does not say it already: the whole source's
 * range button reads "Whole source 0:04".
 */
const duration = computed(() => {
  const ranged = sources.active !== null && editor.job !== null
  // The phone's range button has no room for a length.
  if (ranged && editor.range.kind === 'full' && !phone.value) return null
  return formatDuration(sources.active?.source?.container?.duration)
})

/** Whether the phone's layout hides this part: it stays mounted, and keeps its state. */
function hides(part: WorkspacePart): boolean {
  return phone.value && ui.part !== part
}

function boxOf(part: WorkspacePart): Record<string, unknown> {
  return { 'data-workspace-part': part, inert: hides(part) || undefined }
}

function partOf(element: Element | null): WorkspacePart | null {
  const box = element?.closest<HTMLElement>('[data-workspace-part]')
  return WORKSPACE_PARTS.find((part) => part === box?.dataset.workspacePart) ?? null
}

// Before the page changes: a part that hides takes the focus away.
watch([() => ui.part, phone], async (_now, [, wasPhone]) => {
  const focused = document.activeElement
  const part = partOf(focused)
  if (part === null) return
  // A window that becomes narrow shows the field that is being typed in.
  if (phone.value && !wasPhone && isTextField(focused)) ui.part = part
  if (!hides(part)) return
  await nextTick()
  if (focusLost() || document.activeElement === focused) focusWorkspace()
})

// Removing the last source takes the tabs, and the focused tab with them.
watch(
  () => sources.active !== null,
  () => {
    if (focusLost()) focusWorkspace()
  },
  { flush: 'post' },
)
</script>

<template>
  <main class="workspace" :data-platform="platform.kind">
    <FirstRunScreen v-if="firstRunShown" />
    <template v-else>
      <header
        class="workspace__header"
        :class="{ 'workspace__header--empty': sources.active === null }"
      >
        <WorkspaceParts v-if="phone" class="workspace__parts" />
        <div class="workspace__source">
          <!-- Without a source the empty state below is the title the eye reads. -->
          <h1
            v-tooltip.bottom.touch="identity !== null ? (name ?? undefined) : (title ?? undefined)"
            class="workspace__title"
            :class="{ 'rf-sr-only': title === null }"
            data-field="title"
            :title="
              identity !== null ? (name ?? undefined) : phone ? (title ?? undefined) : undefined
            "
          >
            {{ title ?? t('shell.workspace.noSource') }}
          </h1>
          <span v-if="duration" class="workspace__duration" data-field="duration">
            {{ duration }}
          </span>
          <RangeSelector v-if="sources.active !== null && editor.job !== null" />
        </div>
        <div class="workspace__tools">
          <UndoButtons v-if="sources.active !== null" />
          <PresetPicker />
        </div>
      </header>
      <div
        class="workspace__columns"
        :class="{ 'workspace__columns--preview-collapsed': previewCollapsed }"
      >
        <SourcesPanel v-bind="boxOf('sources')" />
        <GroupBanner class="workspace__banner" v-bind="boxOf('edit')" />
        <section
          class="workspace__editor"
          :aria-label="t('shell.workspace.tabs')"
          v-bind="boxOf('edit')"
        >
          <EditorTabs v-if="sources.active !== null">
            <template #above-panels>
              <FileOnlyNote />
              <!-- One strip on screen: here while the preview column is collapsed. -->
              <ProgrammeStrip
                v-if="previewCollapsed"
                class="workspace__strip"
                docked
                :folded-at-first="stripFoldedAtFirst"
              />
            </template>
          </EditorTabs>
          <div v-else class="workspace__empty" data-state="empty">
            <FolderOpen class="workspace__empty-icon" :size="40" aria-hidden="true" />
            <h2 class="workspace__empty-title">{{ t('shell.workspace.emptyTitle') }}</h2>
            <p class="workspace__empty-text">{{ t('shell.workspace.emptyText') }}</p>
            <p class="workspace__empty-text">
              <i18n-t keypath="shell.workspace.emptyShortcut" tag="span" scope="global">
                <template #key>
                  <kbd>{{ t('shell.keys.open') }}</kbd>
                </template>
              </i18n-t>
            </p>
          </div>
        </section>
        <PreviewPanel v-model:collapsed="previewCollapsed" v-bind="boxOf('preview')" />
      </div>
      <StatusBar />
      <MatrixDialog />
      <ScopeChangeDialog />
    </template>
  </main>
</template>

<style scoped>
.workspace {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.workspace__header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--rf-space-2) var(--rf-space-4);
  min-height: 3.25rem;
  padding: var(--rf-space-2) var(--rf-space-4);
  border-bottom: 1px solid var(--rf-color-border);
  background: var(--rf-color-surface);
}

.workspace__source {
  display: flex;
  align-items: center;
  gap: var(--rf-space-3);
  min-width: 0;
}

.workspace__tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2) var(--rf-space-4);
}

.workspace__title {
  overflow: hidden;
  margin: 0;
  font-size: var(--rf-text-title);
  font-weight: var(--rf-font-weight-bold);
  line-height: var(--rf-line-height-tight);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.workspace__duration {
  flex: none;
  color: var(--rf-color-text-muted);
  font-family: var(--rf-font-mono);
  font-size: var(--rf-font-size-sm);
  font-variant-numeric: tabular-nums;
}

.workspace__columns {
  display: grid;
  flex: 1;
  /* The preview column holds the clip's length buttons and Encode preview on one row. */
  grid-template-columns: minmax(14rem, 18rem) minmax(0, 1fr) minmax(16rem, 26rem);
  grid-template-rows: auto minmax(0, 1fr);
  min-height: 0;
}

/* `--workspace-preview-gain`: how much wider the editor is with the preview folded than open (the
   grid gives the open preview its largest size). The editor's tabs wrap as they would beside the
   open preview, so the row does not change between a tab that folds it and one that does not. */
.workspace__columns--preview-collapsed {
  --workspace-preview-gain: 23rem;

  grid-template-columns: minmax(14rem, 18rem) minmax(0, 1fr) max(3rem, var(--rf-touch-target));
}

/* Below 1440 px the side columns give way, so that all eight tabs fit beside the open preview. */
@media (60rem <= width < 90rem) {
  .workspace__columns {
    grid-template-columns: minmax(13rem, 17rem) minmax(0, 1fr) minmax(16rem, 21rem);
  }

  .workspace__columns--preview-collapsed {
    --workspace-preview-gain: 18rem;

    grid-template-columns: minmax(13rem, 17rem) minmax(0, 1fr) max(3rem, var(--rf-touch-target));
  }
}

/* A grid gives the side columns their largest size before the editor's 1fr: below 1200 px that
   left the editor no wider than the preview. Here the sources keep their smallest size and the
   preview the least its view buttons and strip need, and the editor takes the rest. */
@media (60rem <= width < 75rem) {
  .workspace__columns {
    grid-template-columns: 13rem minmax(0, 1fr) 20rem;
  }

  .workspace__columns--preview-collapsed {
    --workspace-preview-gain: 17rem;

    grid-template-columns: 13rem minmax(0, 1fr) max(3rem, var(--rf-touch-target));
  }
}

.workspace__columns > :deep(*) {
  min-height: 0;
  overflow: auto;
}

.workspace__columns > :deep(.sources-panel) {
  grid-row: 1 / -1;
  border-right: 1px solid var(--rf-color-border);
}

/* The group's band spans the editor and the preview, which both show its file: one row wide
   enough for all of it, whether the preview is open or not. */
.workspace__columns > .workspace__banner {
  grid-column: 2 / -1;
  overflow: visible;
}

.workspace__editor {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

/* The strip keeps its height when the editor is short; the panels scroll instead. */
.workspace__strip {
  flex: none;
  padding: var(--rf-space-2) var(--rf-space-4);
  border-bottom: 1px solid var(--rf-color-border);
  background: var(--rf-color-surface);
}

.workspace__empty {
  display: grid;
  flex: 1;
  align-content: center;
  justify-items: center;
  gap: var(--rf-space-3);
  padding: var(--rf-space-6) var(--rf-space-4);
  text-align: center;
}

.workspace__empty-icon {
  color: var(--rf-color-text-muted);
}

.workspace__empty-title {
  margin: 0;
  font-size: var(--rf-font-size-xl);
}

.workspace__empty-text {
  max-width: 32rem;
  margin: 0;
  color: var(--rf-color-text-muted);
  text-wrap: balance;
}

kbd {
  padding: 0 0.3em;
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-sm);
  font-family: var(--rf-font-mono);
  font-size: 0.9em;
}

@media (width < 60rem) {
  /* The title takes a line of its own when the range would not fit beside it. */
  .workspace__source {
    flex-wrap: wrap;
  }

  /* One column that scrolls: each part keeps its own height instead of sharing the screen. */
  .workspace__columns,
  .workspace__columns--preview-collapsed {
    --workspace-preview-gain: 0rem;

    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
    grid-auto-rows: max-content;
    overflow: auto;
  }

  .workspace__columns > :deep(.sources-panel) {
    grid-row: auto;
    max-block-size: 40dvh;
    border-right: none;
    border-bottom: 1px solid var(--rf-color-border);
  }

  .workspace__columns > .workspace__banner {
    grid-column: auto;
  }

  /* The tab panels are a size container and take no height from their content: in one column
     the editor needs a height of its own, about the room between the header and the status bar. */
  .workspace__editor {
    block-size: max(28rem, 100dvh - 12rem);
  }
}

:root[data-layout='phone'] .workspace {
  container: workspace / inline-size;
}

/* The switch with undo and redo, the title, then the range and the preset. */
:root[data-layout='phone'] .workspace__header {
  display: grid;
  grid-template-columns: fit-content(42%) minmax(0, 1fr) auto;
  gap: var(--rf-space-1) var(--rf-space-2);
  min-height: 0;
  padding: var(--rf-space-1) var(--rf-space-3);
}

:root[data-layout='phone'] .workspace__source,
:root[data-layout='phone'] .workspace__tools {
  display: contents;
}

:root[data-layout='phone'] .workspace__parts {
  grid-area: 1 / 1 / auto / span 2;
}

:root[data-layout='phone'] .workspace__header--empty .workspace__parts {
  grid-column-end: span 3;
}

/* What the header says is about the open file. */
:root[data-layout='phone'] .workspace__header--empty .preset-picker {
  display: none;
}

:root[data-layout='phone'] .undo-buttons {
  grid-area: 1 / 3;
}

:root[data-layout='phone'] .workspace__title {
  grid-area: 2 / 1 / auto / span 2;
  font-size: var(--rf-text-subheading);
}

:root[data-layout='phone'] .workspace__duration {
  grid-area: 2 / 3;
  align-self: center;
  justify-self: end;
}

:root[data-layout='phone'] .range-selector {
  grid-area: 3 / 1;
}

:root[data-layout='phone'] .preset-picker {
  grid-area: 3 / 2 / auto / span 2;
}

/* The parts lie on each other, each with the whole height. Hidden, not taken out: a part without
   a box loses its scroll position and its measured sizes. */
:root[data-layout='phone'] .workspace__columns {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
}

:root[data-layout='phone'] .workspace__columns > [inert] {
  visibility: hidden;
}

:root[data-layout='phone'] .workspace__columns > :deep(:is(.sources-panel, .preview-panel)) {
  grid-area: 1 / 1 / -1 / auto;
  max-block-size: none;
  border: 0;
}

:root[data-layout='phone'] .workspace__columns > .workspace__banner {
  grid-area: 1 / 1;
}

:root[data-layout='phone'] .workspace__editor {
  grid-area: 2 / 1;
  block-size: auto;
}

/* A phone on its side has no height for a second row: the header is one. */
@media (height < 30rem) {
  @container workspace (width >= 40rem) {
    :root[data-layout='phone'] .workspace__header {
      display: flex;
      flex-wrap: nowrap;
      column-gap: var(--rf-space-1);
    }

    :root[data-layout='phone'] .workspace__header--empty {
      justify-content: center;
    }

    :root[data-layout='phone'] .workspace__parts {
      flex: none;
    }

    /* The title gives way: the selects keep their value's first word. */
    :root[data-layout='phone'] .workspace__title {
      flex: 1 1 0;
      min-width: 3rem;
    }

    :root[data-layout='phone'] .undo-buttons {
      flex: none;
    }

    :root[data-layout='phone'] .range-selector {
      flex: 0 1 auto;
      min-width: 7rem;
    }

    /* A grid, so that the picker is never narrower than its trigger's 7rem and its buttons,
       however long the preset's name is. */
    :root[data-layout='phone'] .preset-picker {
      display: grid;
      flex: 0 1 auto;
      grid-auto-flow: column;
      grid-template-columns: minmax(7rem, 1fr);
      min-width: min-content;
    }
  }

  /* No room for the duration too; the range says it. */
  @container workspace (40rem <= width < 46rem) {
    :root[data-layout='phone'] .workspace__duration {
      display: none;
    }
  }
}
</style>
