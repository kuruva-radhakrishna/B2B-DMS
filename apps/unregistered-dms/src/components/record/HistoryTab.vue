<script setup>
// Ownership history (both websites share the view and the rules: core-ui/record). Admin only: ClientRecord lists the tab
// for Admin alone, and nothing is built here for anyone else. Admin sees the whole past (no fresh view, POOL-016).
import { computed } from 'vue'
import OwnershipHistory from '@mh/core-ui/record/OwnershipHistory.vue'
import { ownershipTimeline } from '@mh/core-ui/record/ownershipHistory.js'
import { useDb } from '@/stores/db'
import { isAdmin } from '@/services/access'
import { roleLabel } from '@/utils/labels'
import { LIMITS } from '@/data/masters'

const props = defineProps({ client: Object })
const db = useDb()
// the call logs give every Pool call and its Inactive Pool period (28 Dec 2026), so the History agrees with the Calls tab
const timeline = computed(() => (isAdmin() ? ownershipTimeline({ client: props.client, activities: db.activities, junkLog: db.junkLog, users: db.users, prospectSite: true, calls: db.calls, inactiveDays: LIMITS.INACTIVE_POOL_DAYS }) : null))
</script>
<template>
  <OwnershipHistory v-if="timeline" :timeline="timeline" :user="db.userById" :role-label="roleLabel" />
</template>
