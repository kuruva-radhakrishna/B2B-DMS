<script setup>
// Learning tab of a record (B2B_08 §2.2): enrolments and WhatsApp opt-out. Shared code.
import LearningTab from '@mh/core-ui/lnd/LearningTab.vue'
import { lnd } from '@/services/lnd'
defineProps({ client: Object, readonly: Boolean, since: Number })
</script>
<template><LearningTab :lnd="lnd" :client="client" :readonly="readonly" /></template>