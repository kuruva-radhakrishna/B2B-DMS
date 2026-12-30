<script setup>
// User Management, full page, one copy for both websites (Admin only). `um` is the website's own user-management
// service (src/services/userMgmt.js), `db` its store. The website keeps the address (userId, tab); nothing is decided here.
import { ref, computed, onMounted, watch } from 'vue'
import { Button, FormControl, Switch, TextInput, Badge, toast } from 'frappe-ui'
import { USER_TYPES, SWITCHES, RANK_LABEL, ROLE_ORDER, MODULE_MATRIX, MATRIX_HEAD, typeOf, typeLabel, isNA, defaultOf, branchName, BRANCHES_ON, teamIdOf, teamLabel, liveTeamIds } from './rules.js'
import { SITES, ALL_SCREENS, screenApplies, screenDefault } from './screens.js'
import UserForm from './UserForm.vue'
import UserView from './UserView.vue'
import HandoverWizard from './HandoverWizard.vue'
import Hierarchy from './Hierarchy.vue'
import MasterList from './MasterList.vue'

const props = defineProps({ um: { type: Object, required: true }, db: { type: Object, required: true }, userId: { type: String, default: '' }, tab: { type: String, default: 'users' }, filter: { type: Object, default: null } })
const emit = defineEmits(['open-user', 'update:tab', 'clear-filter'])
const um = props.um; const db = props.db; const info = um.info

const TABS = [['users', 'Users'], ['hierarchy', 'Hierarchy'], ...(BRANCHES_ON ? [['branches', 'Branches']] : []), ['ips', 'IP Addresses'], ['defaults', 'Sub-type defaults'], ['matrix', 'Access by role'], ['audit', 'Audit log']]
const section = computed(() => (TABS.some(([k]) => k === props.tab) ? props.tab : 'users'))
const form = ref(null); const wizard = ref(null)
const q = ref(''); const fType = ref(''); const fSub = ref(''); const fBranch = ref(''); const fTeam = ref(''); const fStatus = ref('Active'); const busy = ref(false)
const uname = (id) => db.userById(id)?.name || '-'
// Team (product owner, 28 Dec 2026): named after its leader (teamOf)
const teamIdFor = (u) => teamIdOf((id) => db.userById(id), u)
const teamText = (u) => teamLabel(db.userById(teamIdFor(u)))
const teamOptions = computed(() => [{ label: 'All teams', value: '' }, ...liveTeamIds(db.users, (id) => db.userById(id)).map((id) => ({ label: teamLabel(db.userById(id)), value: id })).sort((a, b) => a.label.localeCompare(b.label))])
const COLUMNS = ['User ID', 'Name', 'Type', 'Sub Type', 'Lead', 'Team', ...(BRANCHES_ON ? ['Branch'] : []), 'Server access', 'Login', 'Status']
const subOptions = computed(() => [{ label: 'All sub types', value: '' }, ...ROLE_ORDER.filter((r) => !fType.value || typeOf(r) === fType.value).map((r) => ({ label: RANK_LABEL[r], value: r }))])
const users = computed(() => db.users.filter((u) =>
  (!props.filter || props.filter.ids.includes(u.id)) && (!fType.value || typeOf(u.role) === fType.value) && (!fSub.value || u.role === fSub.value) &&
  (!fBranch.value || (u.branch || '-') === fBranch.value) && (!fTeam.value || teamIdFor(u) === fTeam.value) && (!fStatus.value || (fStatus.value === 'Active') === !!u.active) &&
  (!q.value || `${u.name} ${u.userId} ${u.pan} ${u.mhf_id} ${u.email || ''}`.toLowerCase().includes(q.value.trim().toLowerCase()))))
watch(fType, () => { fSub.value = '' })

onMounted(() => { um.tick() })
watch(section, (s) => { if (s === 'audit') um.loadAudit() }, { immediate: true })

// ------------------------------------------------------------------ sub-type defaults (B2B_09 §8.2)
async function setDefault(role, key, label, value) {
  const p = um.defaultsPreview(role, key, value)
  if (!window.confirm(`Change the default of "${label}" for ${RANK_LABEL[role]}? It applies to ${p.affected} person(s) who use the default; ${p.own} with their own setting are not changed.`)) return
  busy.value = true
  try { await um.saveDefault(role, key, value); toast.success('Default changed') } catch (e) { toast.error(e.message || String(e)) } finally { busy.value = false }
}
const defaultTables = computed(() => [
  { title: 'Switches (both websites)', rows: SWITCHES.map((s) => ({ key: s.key, label: s.label, cells: ROLE_ORDER.map((r) => ({ r, na: isNA(r, s.key), on: defaultOf(r, s.key, info.defaults) })) })) },
  ...SITES.map((site) => ({ title: `Screens: ${site.label}`, rows: ALL_SCREENS.filter((x) => x.site === site.key).map((x) => ({ key: x.id, label: x.label, cells: ROLE_ORDER.map((r) => ({ r, na: !screenApplies(r, x), on: !!screenDefault(r, x.id, info.defaults) })) })) })),
])
const fmtAt = (t) => (t ? new Date(t).toLocaleString('en-IN') : '')
const auditRows = computed(() => info.audit.slice(0, 200))
const reqBy = (a) => (a.requestedByName ? `${a.requestedByName} (${a.requestedByEmail})` : '')
</script>

<template>
  <div class="flex min-h-full flex-col">
    <div v-if="info.ok === false" class="mb-3 rounded-4 bg-surface-amber-2 px-3 py-2 text-sm text-ink-amber-8" data-testid="users-bridge-down">The bridge can't be reached, so the shared user list can't be changed right now. The list below is this website's last copy.</div>
    <div v-else-if="info.bridgeOld" class="mb-3 rounded-4 bg-surface-amber-2 px-3 py-2 text-sm text-ink-amber-8" data-testid="users-bridge-old">The bridge is running an older version: IP addresses and the new user fields are not shared between the websites until it is restarted.</div>

    <UserView v-if="userId" :um="um" :db="db" :user-id="userId" @back="emit('open-user', '')" @new="form.openNew()" @edit="(u) => form.openEdit(u)"
      @open-user="(id) => emit('open-user', id)" @deactivate="(u) => wizard.open(u, 'deactivate')" @handover="(u) => wizard.open(u, 'handover')" @reactivate="(u) => wizard.reactivate(u)" />

    <template v-else>
      <div class="mb-3 flex flex-wrap border-b">
        <button v-for="[k, label] in TABS" :key="k" type="button" class="-mb-px border-b-2 px-4 py-2 text-base" :class="section === k ? 'border-outline-blue-3 font-semibold text-ink-gray-9' : 'border-transparent text-ink-gray-6 hover:text-ink-gray-8'" :data-testid="`um-tab-${k}`" @click="emit('update:tab', k)">{{ label }}</button>
      </div>

      <template v-if="section === 'users'">
        <div v-if="filter" class="mb-2 flex items-center gap-2 rounded-4 bg-surface-blue-1 px-3 py-1.5 text-sm text-ink-blue-7" data-testid="silent-filter">
          <span class="lucide-layout-dashboard size-3.5 shrink-0" />
          <span class="min-w-0 truncate">From Dashboard: <b class="font-medium">{{ filter.from }}</b> · {{ users.length }} record{{ users.length === 1 ? '' : 's' }}</span>
          <button class="ml-auto shrink-0 font-medium underline" @click="emit('clear-filter')">Remove filter</button>
        </div>
        <section class="rounded-7 border bg-surface-base">
          <div class="flex flex-wrap items-center gap-2 border-b px-5 py-3">
            <div class="w-72"><TextInput v-model="q" placeholder="Search name, User ID, PAN, MHF ID, email..." data-testid="user-search"><template #prefix><span class="lucide-search size-4 text-ink-gray-5" /></template></TextInput></div>
            <div class="w-52"><FormControl v-model="fType" type="select" :options="[{ label: 'All user types', value: '' }, ...USER_TYPES.map((t) => ({ label: t.label, value: t.key }))]" /></div>
            <div class="w-40"><FormControl v-model="fSub" type="select" :options="subOptions" /></div>
            <div class="w-48"><FormControl v-model="fTeam" type="select" :options="teamOptions" data-testid="user-filter-team" /></div>
            <div v-if="BRANCHES_ON" class="w-40"><FormControl v-model="fBranch" type="select" :options="[{ label: 'All branches', value: '' }, ...info.branches.map((b) => ({ label: b.name, value: b.id })), { label: '-', value: '-' }]" /></div>
            <div class="w-36"><FormControl v-model="fStatus" type="select" :options="[{ label: 'Active', value: 'Active' }, { label: 'Inactive', value: 'Inactive' }, { label: 'All statuses', value: '' }]" /></div>
            <span class="text-sm text-ink-gray-5">{{ users.length }} user{{ users.length === 1 ? '' : 's' }}</span>
            <div class="ml-auto"><Button variant="solid" label="+ New User" data-testid="user-add" @click="form.openNew()" /></div>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full text-base">
              <thead class="text-sm text-ink-gray-5"><tr class="border-b">
                <th v-for="h in COLUMNS" :key="h" class="whitespace-nowrap px-3 py-2.5 text-left font-normal">{{ h }}</th>
              </tr></thead>
              <tbody>
                <tr v-for="u in users" :key="u.id" class="cursor-pointer border-b last:border-0 hover:bg-surface-gray-1" tabindex="0" :data-testid="`user-row-${u.mhf_id}`" @click="emit('open-user', u.id)" @keydown.enter="emit('open-user', u.id)">
                  <td class="px-3 py-2.5 tabular">{{ u.userId }}</td>
                  <td class="px-3 font-medium text-ink-gray-9">{{ u.name }}<span v-if="u.id === db.sessionUserId" class="ml-1 text-xs text-ink-gray-5">(you)</span><div class="text-xs font-normal tabular text-ink-gray-5">{{ u.mhf_id }}<span v-if="u.availability === 'Absent'" class="text-ink-amber-7"> · Absent</span></div></td>
                  <td class="px-3">{{ typeLabel(u.role) }}</td><td class="px-3">{{ RANK_LABEL[u.role] }}</td>
                  <td class="px-3">{{ uname(u.reportsTo) }}</td><td class="whitespace-nowrap px-3">{{ teamText(u) }}</td><td v-if="BRANCHES_ON" class="px-3">{{ branchName(info.branches, u.branch) }}</td>
                  <td class="px-3">{{ u.serverAccess || 'Both' }}</td>
                  <td class="px-3"><Badge :theme="u.disableLogin ? 'red' : 'green'" :label="u.disableLogin ? 'Disabled' : 'Enabled'" /></td>
                  <td class="px-3"><Badge :theme="u.active ? 'green' : 'gray'" :label="u.active ? 'Active' : 'Inactive'" /></td>
                </tr>
                <tr v-if="!users.length"><td :colspan="COLUMNS.length" class="px-4 py-8 text-center text-sm text-ink-gray-5">No users match.</td></tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>

      <Hierarchy v-else-if="section === 'hierarchy'" :um="um" :db="db" @open-user="(id) => emit('open-user', id)" @add-under="(id) => form.openNew({ reportsTo: id })" />
      <MasterList v-else-if="BRANCHES_ON && section === 'branches'" key="branch" :um="um" :db="db" kind="branch" />
      <MasterList v-else-if="section === 'ips'" key="ip" :um="um" :db="db" kind="ip" />

      <section v-else-if="section === 'defaults'" class="space-y-4 rounded-7 border bg-surface-base p-5">
        <p class="text-sm text-ink-gray-6">The starting setting of each switch and screen for each sub type. Changing a default changes everyone of that sub type who uses the default; people with their own setting keep it. "n/a" does not apply to that sub type and stays off.</p>
        <div v-for="t in defaultTables" :key="t.title" class="overflow-x-auto">
          <h2 class="mb-1 text-lg font-semibold">{{ t.title }}</h2>
          <table class="w-full text-sm">
            <thead class="text-ink-gray-5"><tr class="border-b"><th class="w-72 py-2 pr-3 text-left font-normal">Item</th><th v-for="r in ROLE_ORDER" :key="r" class="px-2 text-center font-normal">{{ RANK_LABEL[r] }}</th></tr></thead>
            <tbody>
              <tr v-for="s in t.rows" :key="s.key" class="border-b last:border-0">
                <td class="py-2 pr-3">{{ s.label }}</td>
                <td v-for="c in s.cells" :key="c.r" class="px-2 text-center">
                  <span v-if="c.na" class="text-ink-gray-4" title="Not applicable">n/a</span>
                  <Switch v-else :model-value="c.on" :disabled="busy" :aria-label="`${s.label} for ${RANK_LABEL[c.r]}`" @update:model-value="(v) => setDefault(c.r, s.key, s.label, v)" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section v-else-if="section === 'matrix'" class="rounded-7 border bg-surface-base p-5">
        <div class="mb-3 grid gap-3 md:grid-cols-3">
          <div v-for="t in USER_TYPES" :key="t.key" class="rounded-6 border p-3 text-sm"><div class="font-semibold">{{ t.label }}</div><div class="text-ink-gray-6">{{ t.who }}</div><div class="mt-1 text-ink-gray-5">Sees: {{ t.scope }}</div><div class="text-ink-gray-5">Pool: {{ t.pool }}</div><div class="text-ink-gray-5">Sub types: {{ t.ranks.map((r) => RANK_LABEL[r]).join(', ') }}</div></div>
        </div>
        <div class="overflow-x-auto"><table class="w-full text-sm">
          <thead class="text-ink-gray-5"><tr class="border-b"><th v-for="h in MATRIX_HEAD" :key="h" class="px-2 py-1.5 text-left font-normal">{{ h }}</th></tr></thead>
          <tbody><tr v-for="row in MODULE_MATRIX" :key="row[0]" class="border-b last:border-0"><td v-for="(c, i) in row" :key="i" class="px-2 py-1.5" :class="i === 0 ? 'font-medium text-ink-gray-8' : 'text-ink-gray-6'">{{ c === 'N' ? 'No' : c === 'Y' ? 'Yes' : c }}</td></tr></tbody>
        </table></div>
        <p class="mt-2 text-sm text-ink-gray-5">This is the most a sub type can do. Screen access can only narrow it. Manager and AVP sub types are not offered (OPEN).</p>
      </section>

      <section v-else class="overflow-x-auto rounded-7 border bg-surface-base p-5">
        <h2 class="mb-2 text-lg font-semibold">Audit log</h2>
        <table class="w-full text-sm">
          <thead class="text-ink-gray-5"><tr class="border-b"><th v-for="h in ['Date and time', 'Changed by', 'User', 'Type', 'Field', 'Old', 'New', 'Reason', 'Requested By', 'Handover']" :key="h" class="px-2 py-1.5 text-left font-normal">{{ h }}</th></tr></thead>
          <tbody>
            <tr v-for="a in auditRows" :key="a.seq" class="border-b last:border-0"><td class="px-2 py-1.5">{{ fmtAt(a.at) }}</td><td class="px-2">{{ a.byName }}</td><td class="px-2">{{ uname(a.userId) }}</td><td class="px-2">{{ a.type }}</td><td class="px-2">{{ a.field }}</td><td class="px-2">{{ a.old }}</td><td class="px-2">{{ a.new }}</td><td class="px-2">{{ a.reason }}</td><td class="px-2">{{ reqBy(a) }}</td><td class="px-2 tabular">{{ a.handoverId }}</td></tr>
            <tr v-if="!auditRows.length"><td colspan="10" class="px-2 py-6 text-center text-ink-gray-5">No entries yet.</td></tr>
          </tbody>
        </table>
      </section>
    </template>

    <UserForm ref="form" :um="um" :db="db" @saved="(id) => emit('open-user', id)" @deactivate="(u) => wizard.open(u, 'deactivate')" @reactivate="(u) => wizard.reactivate(u)" />
    <HandoverWizard ref="wizard" :um="um" :db="db" />
  </div>
</template>
