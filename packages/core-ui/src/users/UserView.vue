<script setup>
// One user (Figma user view): header with New / Edit, highlight strip, and tabs
// User Information | Screen Access | Team | Audit.
import { ref, computed, watch } from 'vue'
import { Button, Switch, Badge, toast } from 'frappe-ui'
import { AVAILABILITY, RANK_LABEL, typeLabel, scopeOf, maskPan, branchName, effectiveSwitches, downlineIds, dayLabel, BRANCHES_ON, teamIdOf, teamLabel } from './rules.js'
import { screenValues } from './screens.js'
import ScreenAccess from './ScreenAccess.vue'
import DataSelect from '@mh/core-ui/components/DataSelect.vue'

const props = defineProps({ um: { type: Object, required: true }, db: { type: Object, required: true }, userId: { type: String, required: true } })
const emit = defineEmits(['back', 'new', 'edit', 'open-user', 'deactivate', 'handover', 'reactivate'])
const um = props.um; const db = props.db; const info = um.info

const tab = ref('info'); const holds = ref(null); const busy = ref(false)
const TABS = [['info', 'User Information'], ['access', 'Screen Access'], ['team', 'Team'], ['audit', 'Audit']]
const u = computed(() => db.userById(props.userId))
const isSelf = computed(() => u.value?.id === db.sessionUserId)
const uname = (id) => db.userById(id)?.name || '-'
const lead = computed(() => { const m = db.userById(u.value?.reportsTo); return m ? `${m.userId} · ${m.name}` : '-' })
const yn = (v) => (v ? 'Yes' : 'No')
const teamText = (x) => teamLabel(db.userById(teamIdOf((id) => db.userById(id), x))) // product owner, 28 Dec 2026
const branchRow = (x) => (BRANCHES_ON ? [['Branch', branchName(info.branches, x.branch)]] : [])
const strip = computed(() => [
  ['User ID', u.value.userId], ['User PAN', maskPan(u.value.pan)], ['User Type', typeLabel(u.value.role)], ['User Sub Type', RANK_LABEL[u.value.role]],
  ['Lead User', lead.value], ['Team', teamText(u.value)], ...branchRow(u.value), ['Disable Login', yn(u.value.disableLogin)], ['IP Check', yn(u.value.ipCheck)],
])
const sections = computed(() => {
  const x = u.value
  return [
    ['User Details', [['User ID', x.userId], ['User PAN', maskPan(x.pan)], ['User Name', x.name], ['MHF ID', x.mhf_id], ['User Type', typeLabel(x.role)], ['User Sub Type', RANK_LABEL[x.role]], ['Lead User ID', lead.value], ['Date of Joining', dayLabel(x.dateOfJoining)], ...(x.active ? [] : [['Date of Exit', dayLabel(x.dateOfExit)]]), ['Employee ID', x.employeeId || '-'], ['Authorization Email', x.email || '-'], ['Authorization Mobile', x.mobile || '-'], ['Team', teamText(x)], ['Server access', x.serverAccess || 'Both'], ['Data scope', scopeOf(x.role)]]],
    ['Additional Information', [...branchRow(x), ['Disable Login', yn(x.disableLogin)], ['IP Check', yn(x.ipCheck)], ['IP Address', x.ipCheck ? (x.ipAddresses || []).map((id) => { const a = info.ips.find((i) => i.id === id); return a ? `${a.ip} (${a.label})` : id }).join(', ') || '-' : '-']]],
  ]
})
const team = computed(() => {
  const ids = new Set(downlineIds(db.users, props.userId))
  return db.users.filter((x) => ids.has(x.id)).map((x) => ({ u: x, direct: x.reportsTo === props.userId })).sort((a, b) => b.direct - a.direct || a.u.name.localeCompare(b.u.name))
})
const audit = computed(() => info.audit.filter((a) => a.userId === props.userId))

watch(() => [props.userId, u.value?._ver], () => {
  holds.value = null
  um.holdingsBoth(props.userId).then((h) => { holds.value = um.sumHold(h) }).catch(() => { /* other website not reachable: counts stay hidden */ })
  um.loadAudit()
}, { immediate: true })

async function setAvailability(v) {
  busy.value = true
  try { await um.setAvailability(u.value.id, v); toast.success(`${u.value.name} is ${v}`) } catch (e) { toast.error(e.message || String(e)) } finally { busy.value = false }
}
const onActive = (v) => emit(v ? 'reactivate' : 'deactivate', u.value)
const fmtAt = (t) => (t ? new Date(t).toLocaleString('en-IN') : '')
const reqBy = (a) => (a.requestedByName ? `${a.requestedByName} (${a.requestedByEmail})` : '')
</script>

<template>
  <div v-if="u" data-testid="user-view">
    <div class="rounded-7 border bg-surface-gray-1">
      <div class="flex flex-wrap items-center gap-3 px-5 py-4">
        <Button variant="ghost" icon="lucide-arrow-left" label="Back to Users" @click="emit('back')" />
        <span class="flex size-10 items-center justify-center rounded-full bg-surface-gray-3 text-ink-gray-7"><span class="lucide-user size-5" /></span>
        <div><div class="text-sm text-ink-gray-5">User</div><h1 class="text-2xl font-semibold text-ink-gray-9">{{ u.name }}</h1></div>
        <div class="ml-auto flex gap-2">
          <Button label="New" data-testid="user-view-new" @click="emit('new')" />
          <Button v-if="u.active" variant="solid" label="Edit" :disabled="isSelf" :title="isSelf ? 'You cannot change your own access' : ''" data-testid="user-view-edit" @click="emit('edit', u)" />
        </div>
      </div>
      <dl class="grid grid-cols-2 gap-x-4 gap-y-3 px-5 pb-4 md:grid-cols-4 xl:grid-cols-8" data-testid="user-highlights">
        <div v-for="[k, v] in strip" :key="k" class="min-w-0"><dt class="text-xs text-ink-gray-5">{{ k }}</dt><dd class="truncate text-base text-ink-gray-9" :title="v">{{ v }}</dd></div>
      </dl>
    </div>

    <div class="my-3 flex border-b">
      <button v-for="[k, label] in TABS" :key="k" type="button" class="-mb-px border-b-2 px-4 py-2 text-base" :class="tab === k ? 'border-outline-blue-3 font-semibold text-ink-gray-9' : 'border-transparent text-ink-gray-6'" :data-testid="`user-tab-${k}`" @click="tab = k">{{ label }}</button>
    </div>

    <div v-if="tab === 'info'" class="max-w-[640px] space-y-3">
      <template v-for="([title, fields], i) in sections" :key="title">
        <div class="flex items-center gap-4 rounded-4 bg-surface-gray-2 px-3 py-2">
          <span class="text-base font-medium text-ink-gray-9">{{ title }}</span>
          <template v-if="i === 0">
            <Switch :model-value="!!u.active" :disabled="isSelf" aria-label="Active" data-testid="user-view-active" @update:model-value="onActive" />
            <span class="text-base text-ink-gray-7">{{ u.active ? 'Active' : 'Inactive' }}</span>
          </template>
        </div>
        <dl class="grid grid-cols-1 gap-3 px-3 sm:grid-cols-2">
          <div v-for="[k, v] in fields" :key="k" class="border-b pb-1"><dt class="text-xs text-ink-gray-5">{{ k }}</dt><dd class="break-words text-base text-ink-gray-9">{{ v }}</dd></div>
          <div v-if="i === 0" class="border-b pb-1">
            <dt class="text-xs text-ink-gray-5">Availability (Absent approvers are skipped)</dt>
            <dd><div v-if="u.active" class="w-36"><DataSelect :model-value="u.availability || 'Present'" compact :clearable="false" :options="AVAILABILITY" :disabled="busy || isSelf" aria-label="Availability" @update:model-value="setAvailability" /></div><span v-else class="text-base">{{ u.availability || 'Present' }}</span></dd>
          </div>
        </dl>
      </template>
      <div v-if="holds" class="rounded-4 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-6" data-testid="user-holdings">Holds: {{ holds.prospects }} Prospects, {{ holds.leads }} Leads, {{ holds.codes.reduce((s, c) => s + c.bas, 0) }} BAs in {{ holds.codes.length }} Book Code(s) · {{ holds.tasks }} open tasks · {{ holds.approvals }} pending approvals · {{ holds.tracks.length }} learning tracks</div>
      <div v-if="!isSelf" class="flex flex-wrap gap-2">
        <template v-if="u.active">
          <Button label="Hand over records" @click="emit('handover', u)" />
          <Button theme="red" label="Deactivate" :data-testid="`user-deactivate-${u.mhf_id}`" @click="emit('deactivate', u)" />
        </template>
        <Button v-else label="Reactivate" @click="emit('reactivate', u)" />
      </div>
    </div>

    <div v-else-if="tab === 'access'" class="max-w-[640px]">
      <ScreenAccess :role="u.role" :switches="effectiveSwitches(u, info.defaults)" :screens="screenValues(u.role, u.overrides, info.defaults)" :table="info.defaults" :server-access="u.serverAccess || 'Both'" readonly />
      <p class="mt-2 text-sm text-ink-gray-5">Use Edit to change the privileges. A change applies from the person's next action.</p>
    </div>

    <section v-else-if="tab === 'team'" class="rounded-7 border bg-surface-base">
      <table class="w-full text-base">
        <thead class="text-sm text-ink-gray-5"><tr class="border-b"><th v-for="h in ['User ID', 'Name', 'Sub Type', 'Lead', 'Reports', 'Status']" :key="h" class="px-4 py-2.5 text-left font-normal">{{ h }}</th></tr></thead>
        <tbody>
          <tr v-for="t in team" :key="t.u.id" class="cursor-pointer border-b last:border-0 hover:bg-surface-gray-1" @click="emit('open-user', t.u.id)">
            <td class="px-4 py-2 tabular">{{ t.u.userId }}</td><td class="px-4">{{ t.u.name }}</td><td class="px-4">{{ RANK_LABEL[t.u.role] }}</td><td class="px-4">{{ uname(t.u.reportsTo) }}</td><td class="px-4">{{ t.direct ? 'Direct' : 'Indirect' }}</td>
            <td class="px-4"><Badge :theme="t.u.active ? 'green' : 'gray'" :label="t.u.active ? 'Active' : 'Inactive'" /></td>
          </tr>
          <tr v-if="!team.length"><td colspan="6" class="px-4 py-8 text-center text-sm text-ink-gray-5">No one reports to {{ u.name }}.</td></tr>
        </tbody>
      </table>
    </section>

    <section v-else class="overflow-x-auto rounded-7 border bg-surface-base">
      <table class="w-full text-sm">
        <thead class="text-ink-gray-5"><tr class="border-b"><th v-for="h in ['Date and time', 'Changed by', 'Type', 'Field', 'Old', 'New', 'Reason', 'Requested By']" :key="h" class="px-3 py-2 text-left font-normal">{{ h }}</th></tr></thead>
        <tbody>
          <tr v-for="a in audit" :key="a.seq" class="border-b last:border-0"><td class="px-3 py-1.5">{{ fmtAt(a.at) }}</td><td class="px-3">{{ a.byName }}</td><td class="px-3">{{ a.type }}</td><td class="px-3">{{ a.field }}</td><td class="px-3">{{ a.old }}</td><td class="px-3">{{ a.new }}</td><td class="px-3">{{ a.reason }}</td><td class="px-3">{{ reqBy(a) }}</td></tr>
          <tr v-if="!audit.length"><td colspan="8" class="px-3 py-8 text-center text-ink-gray-5">No changes recorded for this user.</td></tr>
        </tbody>
      </table>
    </section>
  </div>
  <div v-else class="py-10 text-center text-sm text-ink-gray-5">This user was not found. <button class="underline" @click="emit('back')">Back to Users</button></div>
</template>
