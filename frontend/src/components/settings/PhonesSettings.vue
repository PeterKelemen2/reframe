<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'

import { platform } from '@/platform'
import { usePushStore } from '@/stores/push'

import PhoneList from './PhoneList.vue'
import PhoneSwitch from './PhoneSwitch.vue'

const push = usePushStore()
/** The app says what it offers only after the page has started. */
const inApp = computed(() => platform.app?.has('push') === true)

onMounted(() => void push.check(true))
watch(inApp, (now) => now && void push.check(true))
</script>

<template>
  <div class="phones-settings">
    <PhoneSwitch v-if="inApp" />
    <PhoneList />
  </div>
</template>

<style scoped>
.phones-settings {
  display: grid;
  gap: var(--rf-space-4);
}
</style>
