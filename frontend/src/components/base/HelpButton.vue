<script setup lang="ts">
import { Info } from '@lucide/vue'
import Button from 'primevue/button'
import Popover from 'primevue/popover'
import { ref, useId, useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

/** The ⓘ button and its popover: a short explanation of `label`, as one text or as terms. */
defineProps<{
  /** Already translated; the button reads "About {label}". */
  label: string
  /** Already translated. */
  text?: string
  /** Already translated: each term with its explanation. */
  terms?: { term: string; text: string }[]
  /** -1 in a row whose other buttons are out of the Tab order too. */
  tabindex?: number
}>()

// The button takes the attributes (class, data-action); the popover is apart.
defineOptions({ inheritAttrs: false })

const emit = defineEmits<{ hide: [] }>()

const { t } = useI18n()
const id = useId()
const buttonId = `${id}-button`
const popover = useTemplateRef<InstanceType<typeof Popover>>('popover')
const content = useTemplateRef<HTMLElement>('content')
const open = ref(false)
/** Opened from a menu: the focus goes into the help, so that a screen reader reads it. */
const focusIn = ref(false)

function toggle(event: Event): void {
  focusIn.value = false
  open.value = !open.value
  popover.value?.toggle(event)
}

/** Shows the help beside its button from elsewhere (a context menu), with the focus in it. */
function show(): void {
  // After the click that asked for it: the popover closes on any click outside it.
  setTimeout(() => {
    const anchor = document.getElementById(buttonId)
    if (anchor === null) return
    focusIn.value = true
    open.value = true
    popover.value?.show({ currentTarget: anchor } as unknown as Event, anchor)
  })
}

function shown(): void {
  open.value = true
  if (focusIn.value) content.value?.focus()
}

function hidden(): void {
  open.value = false
  focusIn.value = false
  emit('hide')
}

defineExpose({ show })
</script>

<template>
  <Button
    v-bind="$attrs"
    :id="buttonId"
    class="rf-help"
    :tabindex="tabindex"
    text
    rounded
    size="small"
    :aria-label="t('base.field.help', { label })"
    :aria-expanded="open"
    :aria-controls="id"
    @click="toggle"
  >
    <template #icon>
      <Info :size="16" aria-hidden="true" />
    </template>
  </Button>
  <!-- Not modal: the help is a note beside its control, and the page stays usable. -->
  <Popover
    ref="popover"
    :pt="{ root: { id, 'aria-modal': false, 'aria-labelledby': buttonId } }"
    @show="shown"
    @hide="hidden"
  >
    <div ref="content" class="rf-help__content" tabindex="-1">
      <p v-if="text" class="rf-help__text">{{ text }}</p>
      <dl v-if="terms?.length" class="rf-help__terms">
        <div v-for="entry in terms" :key="entry.term" class="rf-help__entry">
          <dt>{{ entry.term }}</dt>
          <dd>{{ entry.text }}</dd>
        </div>
      </dl>
    </div>
  </Popover>
</template>

<style scoped>
.rf-help {
  flex: none;
  width: 1.75rem;
  height: 1.75rem;
  padding: 0;
  color: var(--rf-color-text-muted);
}

.rf-help__content {
  display: grid;
  gap: var(--rf-space-2);
  max-width: 22rem;
  outline: none;
}

.rf-help__text {
  margin: 0;
}

.rf-help__terms {
  display: grid;
  gap: var(--rf-space-2);
  margin: 0;
}

.rf-help__entry {
  display: grid;
  gap: 0.125rem;
}

.rf-help__entry dt {
  font-weight: var(--rf-font-weight-medium);
}

.rf-help__entry dd {
  margin: 0;
  color: var(--rf-color-text-muted);
}
</style>
