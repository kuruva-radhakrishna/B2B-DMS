<script setup>
// Branch and IP Address masters (UM-004, UM-005): add, rename / relabel, deactivate (never while in use).
import { ref, computed } from 'vue'
import { Button, TextInput, Badge, toast } from 'frappe-ui'
import { branchUsers, ipUsers } from './rules.js'

const props = defineProps({ um: { type: Object, required: true }, db: { type: Object, required: true }, kind: { type: String, required: true } })
const um = props.um; const db = props.db
const isIp = computed(() => props.kind === 'ip')
const rows = computed(() => (isIp.value ? um.info.ips : um.info.branches))
const used = (id) => (isIp.value ? ipUsers(db.users, id) : branchUsers(db.users, id)).length
const add = ref({ ip: '', name: '' }); const edit = ref(null); const busy = ref(false)
const run = async (fn, ok) => { busy.value = true; try { await fn(); toast.success(ok); return true } catch (e) { toast.error(e.message || String(e)); return false } finally { busy.value = false } }
async function create() {
  const v = add.value
  if (await run(() => (isIp.value ? um.saveIp({ ip: v.ip, label: v.name }) : um.saveBranch({ name: v.name })), isIp.value ? 'IP address added' : 'Branch added')) add.value = { ip: '', name: '' }
}
async function rename() {
  const e = edit.value
  if (await run(() => (isIp.value ? um.saveIp({ id: e.id, label: e.name }) : um.saveBranch({ id: e.id, name: e.name })), 'Saved')) edit.value = null
}
const setActive = (r, v) => run(() => (isIp.value ? um.setIpActive(r.id, v) : um.setBranchActive(r.id, v)), v ? 'Activated' : 'Deactivated')
</script>

<template>
  <section class="rounded-7 border bg-surface-base" :data-testid="`master-${kind}`">
    <form class="flex flex-wrap items-center gap-2 border-b px-5 py-3" @submit.prevent="create">
      <div v-if="isIp" class="w-52"><TextInput v-model="add.ip" placeholder="IPv4 address" data-testid="ip-address" /></div>
      <div class="w-64"><TextInput v-model="add.name" :placeholder="isIp ? 'Label, for example Mumbai office' : 'Branch name'" :data-testid="`${kind}-name`" /></div>
      <Button type="submit" variant="solid" :label="isIp ? 'Add IP address' : 'Add branch'" :loading="busy" :data-testid="`${kind}-add`" />
    </form>
    <table class="w-full text-base">
      <thead class="text-sm text-ink-gray-5"><tr class="border-b">
        <th v-if="isIp" class="px-5 py-2.5 text-left font-normal">IP address</th>
        <th class="px-5 py-2.5 text-left font-normal">{{ isIp ? 'Label' : 'Branch' }}</th>
        <th class="px-3 py-2.5 text-left font-normal">Active users</th><th class="px-3 py-2.5 text-left font-normal">Status</th><th />
      </tr></thead>
      <tbody>
        <tr v-for="r in rows" :key="r.id" class="border-b last:border-0">
          <td v-if="isIp" class="px-5 py-2 tabular">{{ r.ip }}</td>
          <td class="px-5 py-2">
            <form v-if="edit?.id === r.id" class="flex items-center gap-2" @submit.prevent="rename"><div class="w-56"><TextInput v-model="edit.name" /></div><Button type="submit" size="sm" variant="solid" label="Save" /><Button size="sm" variant="ghost" label="Cancel" @click="edit = null" /></form>
            <span v-else>{{ isIp ? r.label : r.name }}</span>
          </td>
          <td class="px-3 tabular">{{ used(r.id) }}</td>
          <td class="px-3"><Badge :theme="r.active ? 'green' : 'gray'" :label="r.active ? 'Active' : 'Inactive'" /></td>
          <td class="whitespace-nowrap px-3 text-right">
            <Button size="sm" variant="ghost" :label="isIp ? 'Edit label' : 'Rename'" @click="edit = { id: r.id, name: isIp ? r.label : r.name }" />
            <Button v-if="r.active" size="sm" variant="ghost" label="Deactivate" :disabled="!!used(r.id) || busy" :title="used(r.id) ? 'In use: it cannot be deactivated' : ''" @click="setActive(r, false)" />
            <Button v-else size="sm" variant="ghost" label="Activate" :disabled="busy" @click="setActive(r, true)" />
          </td>
        </tr>
        <tr v-if="!rows.length"><td :colspan="isIp ? 5 : 4" class="px-4 py-8 text-center text-sm text-ink-gray-5">Nothing added yet.</td></tr>
      </tbody>
    </table>
    <p v-if="isIp" class="border-t px-5 py-2 text-sm text-ink-gray-5">The list is stored here; refusing a sign-in from another address is done by the production login server.</p>
  </section>
</template>
