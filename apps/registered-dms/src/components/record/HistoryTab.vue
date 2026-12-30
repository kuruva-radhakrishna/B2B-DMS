<script setup>
// Ownership history (both websites share the view and the rules: core-ui/record). Admin only: ClientRecord lists the tab
// for Admin alone, and nothing is built here for anyone else. Admin sees the whole past (no fresh view, POOL-016).
import { computed } from 'vue'
import OwnershipHistory from '@mh/core-ui/record/OwnershipHistory.vue'
import { ownershipTimeline } from '@mh/core-ui/record/ownershipHistory.js'
import { useDb } from '@/stores/db'
import { isAdmin } from '@/services/access'
import { roleLabel } from '@/utils/labels'

const props = defineProps({ client: Object })
const db = useDb()
const timeline = computed(() => (isAdmin() ? ownershipTimeline({ client: props.client, activities: db.activities, junkLog: db.junkLog, users: db.users, prospectSite: false }) : null))
</script>
<template>
  <OwnershipHistory v-if="timeline" :timeline="timeline" :user="db.userById" :role-label="roleLabel" />
</template>
