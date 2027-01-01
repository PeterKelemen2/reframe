<script setup lang="ts">
import StatusDot from '@/components/base/StatusDot.vue'
import type { StatusTone } from '@/components/base/types'

/** The state of a build as a badge, which stands where the other builds have their buttons. */
defineProps<{
  tone: StatusTone
  /** Already translated. */
  label: string
}>()
</script>

<template>
  <span class="build-status" :class="`build-status--${tone}`" data-field="status">
    <StatusDot :tone="tone" :label="label" show-label />
  </span>
</template>

<style scoped>
.build-status {
  display: inline-flex;
  padding: var(--rf-space-1) var(--rf-space-3);
  border: 1px solid var(--rf-color-border);
  border-radius: var(--rf-radius-pill);
  corner-shape: round;
  color: var(--rf-color-text);
  font-size: var(--rf-font-size-sm);
  font-weight: var(--rf-font-weight-medium);
}

.build-status--ok {
  border-color: var(--p-status-ok-border-color);
  background: var(--p-status-ok-background);
}

.build-status--warn {
  border-color: var(--p-status-warn-border-color);
  background: var(--p-status-warn-background);
}

.build-status--error {
  border-color: var(--p-status-error-border-color);
  background: var(--p-status-error-background);
}
</style>
