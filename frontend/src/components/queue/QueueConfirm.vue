<script setup lang="ts">
import ConfirmDialog from 'primevue/confirmdialog'

import { QUEUE_CONFIRM } from './confirm'
</script>

<template>
  <ConfirmDialog :group="QUEUE_CONFIRM" />
</template>
