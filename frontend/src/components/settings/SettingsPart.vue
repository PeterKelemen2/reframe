<script setup lang="ts">
/** A framed part of a settings section: a header that stands apart, then rows from edge to edge. */
defineProps<{
  /** Already translated. */
  description?: string
  /** Only the header shows. */
  folded?: boolean
}>()

defineSlots<{
  default?(): unknown
  /** The heading element. */
  title(): unknown
  actions?(): unknown
}>()
</script>

<template>
  <section class="settings-part" :class="{ 'settings-part--folded': folded }">
    <header class="settings-part__header">
      <div class="settings-part__text">
        <slot name="title" />
        <p v-if="description" class="settings-part__description">{{ description }}</p>
      </div>
      <slot name="actions" />
    </header>
    <slot />
  </section>
</template>

<style scoped>
/* Blocks and flex boxes: WebKit takes minutes to lay out a long list in many nested grids. */
.settings-part {
  min-width: 0;
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-md);
}

.settings-part__header {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--rf-space-2) var(--rf-space-4);
  padding: var(--rf-space-3) var(--rf-space-4);
  border-radius: inherit;
  background: var(--rf-color-bg);
}

.settings-part:not(.settings-part--folded) > .settings-part__header:not(:last-child) {
  border-bottom: 1px solid var(--rf-color-border);
  border-end-start-radius: 0;
  border-end-end-radius: 0;
}

.settings-part__text {
  flex: 1 1 16rem;
  min-width: 0;
}

.settings-part__text :slotted(h3) {
  margin: 0;
  font-size: var(--rf-text-subheading);
  font-weight: var(--rf-font-weight-bold);
  line-height: var(--rf-line-height-tight);
}

.settings-part__description {
  margin: var(--rf-space-1) 0 0;
  color: var(--rf-color-text-muted);
  font-size: var(--rf-font-size-sm);
}
</style>
