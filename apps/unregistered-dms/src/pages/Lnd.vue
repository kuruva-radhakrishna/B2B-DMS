<script setup>
// L&D (B2B_08): one sidebar entry; Tracks and Enrolments are tabs on this page (product owner, 28 Dec 2026). The pages
// are shared code (@mh/core-ui/lnd); this page hands them this website's L&D service and the tabs this person may open.
import { computed } from 'vue'
import LndPage from '@mh/core-ui/lnd/LndPage.vue'
import { lndTabsFor } from '@mh/core-ui/users/screens.js'
import { useDb } from '@/stores/db'
import { lnd } from '@/services/lnd'
defineProps({ section: { type: String, default: '' } })
const db = useDb()
const tabs = computed(() => lndTabsFor(db.me, 'Unregistered'))
</script>
<template><LndPage :lnd="lnd" :section="section" :tabs="tabs" /></template>
