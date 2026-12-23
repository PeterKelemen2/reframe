<script setup lang="ts">
import { cancelFold, fold, unfold } from './fold'

/** Its one element, with a `v-show` or a `v-if`, folds open and shut instead of jumping. */
defineSlots<{ default(): unknown }>()
/** The element is out of sight. */
const emit = defineEmits<{ folded: [] }>()
</script>

<template>
  <Transition
    :css="false"
    @enter="unfold"
    @leave="fold"
    @enter-cancelled="cancelFold"
    @leave-cancelled="cancelFold"
    @after-leave="emit('folded')"
  >
    <slot />
  </Transition>
</template>
