<script setup>
// Advisor selection for Admin bulk actions (Fig 23463; D06 §3.6). No 1500 load here: the limit counts Prospects + Leads only.
// Inactive specialists are not offered (D06 §7.6 [CONFIRM]).
import { ref, computed, watch } from 'vue'
import { Dialog, Button } from 'frappe-ui'
import { useDb } from '@/stores/db'
import { canOwnRecords } from '@/services/access'
import PersonSelect from '@mh/core-ui/components/PersonSelect.vue'

const props = defineProps({ title: { type: String, default: 'Assign to' }, message: String, count: Number, confirmLabel: { type: String, default: 'ASSIGN' } })
const open = defineModel('open', { default: false })
const emit = defineEmits(['pick'])
const db = useDb()
const advisor = ref('')
watch(open, (v) => { if (v) advisor.value = '' })
const advisors = computed(() => db.users.filter((u) => u.active && canOwnRecords(u))) // ROLE-004
function go() { if (!advisor.value) return; emit('pick', advisor.value); open.value = false }
</script>
<template>
  <Dialog v-model:open="open" :title="title" size="md">
    <p v-if="message || count" class="mb-4 text-p-sm text-ink-gray-7">{{ message || `Are you sure you want to update ${count} client(s)?` }}</p>
    <PersonSelect v-model="advisor" label="Assigned to" required :people="advisors" :users="db.users" data-testid="advisor-picker" />
    <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="open = false" /><Button variant="solid" :label="confirmLabel" :disabled="!advisor" @click="go" /></div></template>
  </Dialog>
</template>
