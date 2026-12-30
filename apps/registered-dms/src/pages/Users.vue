<script setup>
// User Management (Admin only). The screens and rules are shared by both websites (@mh/core-ui/users); the list of people
// is ONE list, kept in the bridge's directory. /users is the list and the other tabs, /users/:id one person.
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import UsersAdmin from '@mh/core-ui/users/UsersAdmin.vue'
import PageHeader from '@/components/PageHeader.vue'
import { useDb } from '@/stores/db'
import { um } from '@/services/userMgmt'

const props = defineProps({ id: { type: String, default: '' } })
const db = useDb(); const route = useRoute(); const router = useRouter()
const filter = computed(() => (route.query.ids ? { ids: String(route.query.ids).split(','), from: String(route.query.from || '') } : null))
const tab = computed(() => String(route.query.tab || 'users'))
const crumbs = computed(() => [{ label: 'Administration', to: '/users' }, { label: 'Users', to: '/users' }, ...(props.id ? [{ label: db.userById(props.id)?.name || 'User' }] : [])])
const openUser = (id) => router.push(id ? { path: `/users/${id}`, query: route.query } : { path: '/users', query: route.query })
const setTab = (t) => router.replace({ query: { ...route.query, tab: t } })
const clearFilter = () => router.replace({ query: { tab: tab.value } })
</script>
<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <PageHeader :crumbs="crumbs" />
    <div class="dms-scroll min-h-0 flex-1 overflow-auto p-4">
      <UsersAdmin :um="um" :db="db" :user-id="props.id" :tab="tab" :filter="filter" @open-user="openUser" @update:tab="setTab" @clear-filter="clearFilter" />
    </div>
  </div>
</template>
