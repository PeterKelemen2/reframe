<script setup lang="ts">
import ConfirmDialog from 'primevue/confirmdialog'
import type { ComponentPublicInstance } from 'vue'

import { QUEUE_CONFIRM, queueDialog } from './confirm'

function hold(dialog: Element | ComponentPublicInstance | null): void {
  queueDialog.value = dialog as typeof queueDialog.value
}
</script>

<template>
  <ConfirmDialog :ref="hold" :group="QUEUE_CONFIRM" />
</template>
