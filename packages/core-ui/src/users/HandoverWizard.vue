<script setup>
// Deactivation / hand over wizard (B2B_09 §13) and reactivation (§14). Rules: users/rules.js, users/handover.js.
import { ref, computed, reactive } from 'vue'
import { Dialog, Button, FormControl, TextInput, toast } from 'frappe-ui'
import { SERVER_ACCESS, USER_TYPES, RANK_LABEL, typeOf, typeLabel, managerOptions, reportsToError, joiningError, exitError, handoverLeadError, dayLabel, teamOptionIds, teamLabel } from './rules.js'
import { MODES, buildPlan, impact, toPool, overLimit } from './handover.js'
import RequestedBy from './RequestedBy.vue'
import './errors.css'

const props = defineProps({ um: { type: Object, required: true }, db: { type: Object, required: true } })
const um = props.um; const db = props.db; const info = um.info
const uname = (id) => db.userById(id)?.name || '-'
const requestedByRef = ref(null)

// ------------------------------------------------------------------ reactivation (§14)
const re = ref(null)
// BO-UC 4.1: User Type is confirmed again; Sub Type, Lead and Date of Joining start blank
function openReactivate(u) {
  const last = db.userById(u.reportsTo)
  re.value = { id: u.id, name: u.name, type: '', role: '', reportsTo: '', dateOfJoining: '', teamOf: '', serverAccess: u.serverAccess || 'Both', wasRole: `${typeLabel(u.role)}, ${RANK_LABEL[u.role]}`, wasLead: last ? `${last.name}${last.active ? '' : ' (Inactive)'}` : '-', wasJoined: dayLabel(u.dateOfJoining), errors: {}, err: '' }
}
const reSubTypes = computed(() => (USER_TYPES.find((t) => t.key === re.value?.type)?.ranks || []).map((r) => ({ label: RANK_LABEL[r], value: r })))
const reOptions = computed(() => { const r = re.value; const u = r && db.userById(r.id); return u && r.role && r.role !== 'Admin' ? managerOptions(db.users, { ...u, role: r.role }).map((m) => ({ label: `${m.userId} · ${m.name} (${RANK_LABEL[m.role]})`, value: m.id })) : [] })
function onReType() { const r = re.value; r.role = r.type === 'Admin' ? 'Admin' : ''; r.reportsTo = ''; r.teamOf = '' }
// Team (product owner, 28 Dec 2026): own team or someone above the new Lead; left on Default it follows the Lead
const reTeams = computed(() => { const r = re.value; const u = r && db.userById(r.id); return u && r.role ? teamOptionIds(db.users, { ...u, role: r.role, reportsTo: r.reportsTo }).map((id) => ({ label: id === r.id ? 'Own team' : teamLabel(db.userById(id)), value: id })) : [] })
async function doReactivate() {
  const r = re.value; r.err = ''
  const e = {}
  if (!r.type) e.type = 'Choose the User Type.'
  if (!r.role) e.role = 'Choose the User Sub Type.'
  else if (r.role !== 'Admin') { const x = reportsToError(db.users, { ...db.userById(r.id), role: r.role }, r.reportsTo); if (x) e.reportsTo = x }
  const doj = r.role ? joiningError(r.role, r.dateOfJoining, um.today()) : ''
  if (doj) e.dateOfJoining = doj
  r.errors = e
  if (Object.keys(e).length) return
  const requestedBy = await requestedByRef.value.ask() // BO-UC 5
  if (!requestedBy) return
  try { await um.reactivate(r.id, { role: r.role, reportsTo: r.reportsTo, dateOfJoining: r.dateOfJoining, teamOf: r.teamOf, serverAccess: r.serverAccess, requestedBy }); toast.success(`${r.name} is Active again`); re.value = null } catch (ex) { r.err = ex.message || String(ex) }
}

// ------------------------------------------------------------------ deactivation / hand over wizard (§13)
const wz = ref(null)
const STEPS = ['Holdings', 'Allocate', 'Meets, tracks and people', 'Review and confirm']
async function openWizard(u, mode = 'deactivate') {
  const w = reactive({ user: u, mode, step: 1, h: null, error: '', loading: true, busy: false, reason: '', dateOfExit: '', planMode: 'one', one: '', recv: [], typeSel: { prospects: '', leads: '', codes: {} }, custom: { prospects: [{ userId: '', count: 0 }], leads: [{ userId: '', count: 0 }], codes: {} }, tracks: {}, reports: {}, sameMgr: '' })
  wz.value = w
  await refreshHoldings(w)
}
defineExpose({ open: openWizard, reactivate: openReactivate })
async function refreshHoldings(w) {
  w.loading = true; w.error = ''
  try {
    const h = um.sumHold(await um.holdingsBoth(w.user.id)); w.h = h
    for (const t of h.tracks) if (!(t.id in w.tracks)) w.tracks[t.id] = ''
    for (const r of directReports(w)) if (!(r.id in w.reports)) w.reports[r.id] = w.user.reportsTo && w.user.reportsTo !== w.user.id ? w.user.reportsTo : ''
  } catch (e) { w.error = e.message } finally { w.loading = false }
}
const directReports = (w) => db.users.filter((x) => x.reportsTo === w.user.id && x.active)
const totals = (w) => ({ prospects: w.h?.prospects || 0, leads: w.h?.leads || 0, codes: w.h?.codes || [] })
const holdsAnything = (w) => !!w.h && (w.h.prospects || w.h.leads || w.h.codes.length)
const recvAll = (w) => um.receivers(w.user.id)
const recvP = (w) => um.receivers(w.user.id, 'Unregistered')
const recvR = (w) => um.receivers(w.user.id, 'Registered')
const POOL_OPT = { label: 'Return to Pool', value: '__pool' }
const opt = (list, pool) => [{ label: 'Choose...', value: '' }, ...(pool ? [POOL_OPT] : []), ...list.map((r) => ({ label: `${r.name}${r.absent ? ' (Absent)' : ''} - ${r.pl} Prospects + Leads`, value: r.id }))]
const fix = (v) => (v === '__pool' ? null : v)
function planOf(w) {
  const t = totals(w)
  if (w.planMode === 'one') return buildPlan('one', t, { one: w.one })
  if (w.planMode === 'split') { const have = {}; for (const id of w.recv) have[id] = (um.holdingsOf(id).Registered?.codes || []).reduce((s, c) => s + c.bas, 0); return buildPlan('split', t, { receivers: w.recv, have }) }
  if (w.planMode === 'type') return buildPlan('type', t, { type: { prospects: fix(w.typeSel.prospects), leads: fix(w.typeSel.leads), codes: w.typeSel.codes } })
  return buildPlan('custom', t, { custom: { prospects: w.custom.prospects.map((r) => ({ userId: fix(r.userId), count: r.count })), leads: w.custom.leads.map((r) => ({ userId: fix(r.userId), count: r.count })), codes: w.custom.codes } })
}
const tracksOf = (w) => (w.h?.tracks || []).map((t) => ({ id: t.id, site: t.site, title: t.title, to: w.tracks[t.id] }))
const reportsOf = (w) => directReports(w).map((r) => ({ id: r.id, to: w.reports[r.id] }))
const wizError = (w) => (w.h ? um.wizardError(w.user.id, totals(w), planOf(w), { tracks: tracksOf(w), reports: reportsOf(w) }) : '')
const allocError = (w) => um.wizardError(w.user.id, totals(w), planOf(w), { tracks: [], reports: [] })
const over = (w) => overLimit(planOf(w), um.plOf, 1500).map((x) => ({ ...x, name: uname(x.userId) }))
const mgrOpts = (w, r) => { const list = db.users.map((x) => (x.id === w.user.id ? { ...x, active: false } : x)); return managerOptions(list, db.users.find((x) => x.id === r.id)).filter((m) => m.id !== w.user.id && !handoverLeadError(db.users, w.user.id, r.id, m.id)).map((m) => ({ label: `${m.name} (${RANK_LABEL[m.role]})`, value: m.id })) }
const lndOpts = (w) => db.users.filter((x) => x.active && typeOf(x.role) === 'LND' && x.id !== w.user.id).map((x) => ({ label: x.name, value: x.id }))
const nextOk = (w) => {
  if (w.step === 1) return !w.loading && !w.error && !w.h?.pendingReg
  if (w.step === 2) return !holdsAnything(w) || !allocError(w)
  if (w.step === 3) return !wizError(w)
  return !wizError(w) && !!w.reason.trim() && !doeError(w)
}
const doeError = (w) => (w.mode === 'handover' ? '' : exitError(w.dateOfExit, w.user.dateOfJoining))
const impactRows = (w) => Object.entries(impact(totals(w), planOf(w))).map(([id, x]) => ({ id, name: uname(id), ...x }))
const skipAlloc = (w) => !holdsAnything(w)
function next(w) {
  w.error = ''
  w.step = w.step === 1 && skipAlloc(w) ? 3 : w.step + 1
}
function back(w) { w.error = ''; w.step = w.step === 3 && skipAlloc(w) ? 1 : w.step - 1 }
const addRow = (w, k) => w.custom[k].push({ userId: '', count: 0 })
async function confirmHandover(w) {
  const requestedBy = w.mode === 'handover' ? {} : await requestedByRef.value.ask() // BO-UC 5: deactivation
  if (!requestedBy) return
  w.busy = true; w.error = ''
  try {
    const plan = planOf(w)
    await um.runHandover({ userId: w.user.id, mode: w.mode === 'handover' ? 'handover' : 'deactivate', reason: w.reason, dateOfExit: w.dateOfExit, requestedBy, totals: totals(w), plan, tracks: tracksOf(w), reports: reportsOf(w) })
    toast.success(w.mode === 'handover' ? 'Records handed over' : `${w.user.name} is deactivated`)
    wz.value = null
  } catch (e) {
    w.error = e.message || String(e) // everything applied was put back (all or nothing)
    if (/Holdings changed/.test(w.error)) { await refreshHoldings(w); w.step = 1 }
  } finally { w.busy = false }
}
</script>

<template>
  <div>
    <!-- reactivate -->
    <Dialog :model-value="!!re" title="Reactivate user" size="lg" @update:model-value="(v) => { if (!v) re = null }">
      <div v-if="re" class="space-y-3">
        <p class="text-sm text-ink-gray-6">{{ re.name }} comes back with the same User ID, MHF ID and old details; no records return automatically. Enter these again. Before: {{ re.wasRole }}; Lead {{ re.wasLead }}; joined {{ re.wasJoined }}.</p>
        <div :class="re.errors.type && 'um-err'"><FormControl v-model="re.type" label="User Type" type="select" required :options="[{ label: 'Choose...', value: '' }, ...USER_TYPES.map((t) => ({ label: t.label, value: t.key }))]" :error="re.errors.type" @update:model-value="onReType" /></div>
        <div :class="re.errors.role && 'um-err'"><FormControl v-model="re.role" label="User Sub Type" type="select" required :options="[{ label: 'Choose...', value: '' }, ...reSubTypes]" :error="re.errors.role" @update:model-value="re.reportsTo = ''; re.teamOf = ''" /></div>
        <div v-if="re.role !== 'Admin'" :class="re.errors.reportsTo && 'um-err'"><FormControl v-model="re.reportsTo" label="Lead User ID" type="select" required :options="[{ label: 'Choose...', value: '' }, ...reOptions]" :error="re.errors.reportsTo" @update:model-value="re.teamOf = ''" /></div>
        <div :class="re.errors.dateOfJoining && 'um-err'"><TextInput v-model="re.dateOfJoining" type="date" label="Date of Joining" :required="re.type === 'AO'" :max="um.today()" :error="re.errors.dateOfJoining" /></div>
        <FormControl v-model="re.teamOf" label="Team" type="select" :options="[{ label: 'Default for the Lead', value: '' }, ...reTeams]" />
        <FormControl v-model="re.serverAccess" label="Server access" type="select" :options="SERVER_ACCESS" />
        <p v-if="re.err" class="text-sm text-ink-red-7">{{ re.err }}</p>
      </div>
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="re = null" /><Button variant="solid" label="Reactivate" @click="doReactivate" /></div></template>
    </Dialog>

    <!-- deactivation / hand over wizard -->
    <Dialog :model-value="!!wz" :title="wz ? (wz.mode === 'handover' ? 'Hand over records of ' : 'Deactivate ') + wz.user.name : ''" size="4xl" @update:model-value="(v) => { if (!v && !wz?.busy) wz = null }">
      <div v-if="wz" class="space-y-4" data-testid="handover-wizard">
        <div class="flex flex-wrap gap-2 text-xs"><span v-for="(s, i) in STEPS" :key="s" class="rounded-full px-2.5 py-1" :class="wz.step === i + 1 ? 'bg-surface-gray-7 text-ink-base' : 'bg-surface-gray-2 text-ink-gray-6'">{{ i + 1 }}. {{ s }}</span></div>
        <div class="text-sm text-ink-gray-6">{{ wz.user.name }} · {{ wz.user.userId }} · {{ typeLabel(wz.user.role) }}, {{ RANK_LABEL[wz.user.role] }}</div>

        <div v-if="wz.loading" class="py-8 text-center text-sm text-ink-gray-5">Counting what {{ wz.user.name }} holds on both servers...</div>

        <template v-else-if="wz.step === 1 && wz.h">
          <table class="w-full text-sm">
            <tbody>
              <tr class="border-b"><td class="py-1.5">Prospects (Unregistered)</td><td class="text-right tabular">{{ wz.h.prospects }}</td></tr>
              <tr class="border-b"><td class="py-1.5">Leads (Unregistered)</td><td class="text-right tabular">{{ wz.h.leads }}</td></tr>
              <tr v-for="c in wz.h.codes" :key="c.code" class="border-b"><td class="py-1.5">Book Code {{ c.code }} (Registered), moves whole</td><td class="text-right tabular">{{ c.bas }} BAs · New {{ c.new }} · Active {{ c.active }} · Inactive {{ c.inactive }}</td></tr>
              <tr class="border-b"><td class="py-1.5">Learning tracks they run</td><td class="text-right tabular">{{ wz.h.tracks.length }}</td></tr>
              <tr class="border-b"><td class="py-1.5">Direct reports</td><td class="text-right tabular">{{ directReports(wz).length }}</td></tr>
              <tr class="border-b"><td class="py-1.5 text-ink-gray-6">Open tasks (stay with the person, for information)</td><td class="text-right tabular">{{ wz.h.tasks }}</td></tr>
              <tr class="border-b"><td class="py-1.5 text-ink-gray-6">Pending approvals as approver (their level is treated as absent)</td><td class="text-right tabular">{{ wz.h.approvals }}</td></tr>
              <tr><td class="py-1.5 text-ink-gray-6">Pool batch (released at confirm)</td><td class="text-right tabular">{{ wz.h.poolBatch }}</td></tr>
            </tbody>
          </table>
          <p v-if="wz.h.pendingReg" class="rounded-4 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7" data-testid="handover-pending-reg">{{ wz.h.pendingReg }} records are awaiting registration. Wait for Registered B2B to accept them. If one has failed, open the client on Prospect B2B and use Retry or Revert.</p>
          <p v-if="!holdsAnything(wz)" class="text-sm text-ink-gray-6">This person holds no Prospects, Leads or BAs, so no allocation is needed.</p>
        </template>

        <template v-else-if="wz.step === 2">
          <div class="flex flex-wrap gap-2"><button v-for="m in MODES" :key="m.key" class="rounded-4 border px-3 py-1.5 text-sm" :class="wz.planMode === m.key ? 'border-outline-gray-4 bg-surface-gray-2 font-medium' : ''" :data-testid="`mode-${m.key}`" @click="wz.planMode = m.key">{{ m.label }}</button></div>
          <div v-if="wz.planMode === 'one'" class="max-w-md"><FormControl v-model="wz.one" label="Receiver of everything" type="select" :options="opt(recvAll(wz))" /></div>
          <div v-else-if="wz.planMode === 'split'">
            <div class="mb-1 text-sm text-ink-gray-6">Tick two or more receivers. Prospects and Leads are divided evenly (random records); Book Codes go whole, largest first, to the receiver with the fewest BAs.</div>
            <label v-for="r in recvAll(wz)" :key="r.id" class="flex items-center gap-2 py-0.5 text-sm"><input v-model="wz.recv" type="checkbox" :value="r.id" /> {{ r.name }}<span v-if="r.absent" class="text-ink-amber-7">(Absent)</span><span class="text-ink-gray-5">{{ r.pl }} Prospects + Leads</span></label>
          </div>
          <div v-else-if="wz.planMode === 'type'" class="grid max-w-2xl grid-cols-2 gap-3">
            <FormControl v-model="wz.typeSel.prospects" :label="`Prospects (${wz.h.prospects})`" type="select" :options="opt(recvP(wz), true)" />
            <FormControl v-model="wz.typeSel.leads" :label="`Leads (${wz.h.leads})`" type="select" :options="opt(recvP(wz), true)" />
            <FormControl v-for="c in wz.h.codes" :key="c.code" v-model="wz.typeSel.codes[c.code]" :label="`Book Code ${c.code} (${c.bas} BAs)`" type="select" :options="opt(recvR(wz))" />
          </div>
          <div v-else class="space-y-3">
            <div v-for="k in ['prospects', 'leads']" :key="k">
              <div class="mb-1 text-sm font-medium">{{ k === 'prospects' ? 'Prospects' : 'Leads' }} ({{ wz.h[k] }}): receiver and count, adding up to exactly {{ wz.h[k] }}</div>
              <div v-for="(r, i) in wz.custom[k]" :key="i" class="mb-1 flex items-center gap-2"><FormControl v-model="r.userId" type="select" :options="opt(recvP(wz), true)" class="w-80" /><input v-model.number="r.count" type="number" min="0" class="w-24 rounded-4 border px-2 py-1 text-sm" /></div>
              <Button size="sm" variant="ghost" label="+ Add row" @click="addRow(wz, k)" />
            </div>
            <div class="grid max-w-2xl grid-cols-2 gap-3"><FormControl v-for="c in wz.h.codes" :key="c.code" v-model="wz.custom.codes[c.code]" :label="`Book Code ${c.code} (${c.bas} BAs)`" type="select" :options="opt(recvR(wz))" /></div>
          </div>
          <p class="text-xs text-ink-gray-5">Everything must be allocated: nothing may stay with {{ wz.user.name }}. BAs can't go to the Pool. Receivers must be Active Activation + Onboarding users with access to the matching server.</p>
          <p v-for="o in over(wz)" :key="o.userId" class="text-sm text-ink-red-7">{{ o.name }}: Prospects + Leads {{ o.before }} to {{ o.after }}, above the limit of 1500.</p>
          <p v-if="allocError(wz)" class="text-sm text-ink-red-7" data-testid="alloc-error">{{ allocError(wz) }}</p>
        </template>

        <template v-else-if="wz.step === 3">
          <div v-if="wz.h.hosted.length" class="text-sm text-ink-gray-6">Hosts {{ wz.h.hosted.length }} future meet occurrence(s): a new host is needed for each (OPEN: not yet connected to the meets module).</div>
          <div v-if="wz.h.tracks.length">
            <div class="mb-1 text-sm font-medium">Learning tracks: new L&D owner</div>
            <div v-for="t in wz.h.tracks" :key="t.id" class="mb-1 flex items-center gap-2 text-sm"><span class="w-80 truncate">{{ t.title }} ({{ t.site }})</span><FormControl v-model="wz.tracks[t.id]" type="select" class="w-64" :options="[{ label: 'Choose...', value: '' }, ...lndOpts(wz)]" /></div>
          </div>
          <div v-if="directReports(wz).length">
            <p class="mb-2 text-sm text-ink-red-7" data-testid="handover-team-message">* This user has active team members, so please assign New Lead User ID for these team members.</p>
            <div class="mb-1 flex items-center gap-2 text-sm font-medium">New Lead User ID
              <FormControl v-model="wz.sameMgr" type="select" class="w-56" :options="[{ label: 'Same Lead for all...', value: '' }, ...mgrOpts(wz, directReports(wz)[0])]" @update:model-value="(v) => v && directReports(wz).forEach((r) => (wz.reports[r.id] = v))" /></div>
            <div v-for="r in directReports(wz)" :key="r.id" class="mb-1 flex items-center gap-2 text-sm"><span class="w-60 truncate">{{ r.name }} ({{ RANK_LABEL[r.role] }})</span><FormControl v-model="wz.reports[r.id]" type="select" class="w-72" :options="[{ label: 'Choose...', value: '' }, ...mgrOpts(wz, r)]" /></div>
          </div>
          <p v-if="!wz.h.tracks.length && !directReports(wz).length && !wz.h.hosted.length" class="text-sm text-ink-gray-6">Nothing to reassign here.</p>
          <p v-if="wizError(wz)" class="text-sm text-ink-red-7">{{ wizError(wz) }}</p>
        </template>

        <template v-else-if="wz.step === 4">
          <div v-for="r in impactRows(wz)" :key="r.id" class="rounded-4 border px-3 py-2 text-sm"><b>{{ r.name }}</b> · Prospects +{{ r.prospects }} · Leads +{{ r.leads }} · BAs +{{ r.bas }}<span v-if="r.codes.length"> ({{ r.codes.join(', ') }})</span></div>
          <div v-if="toPool(planOf(wz)).prospects || toPool(planOf(wz)).leads" class="text-sm">Returning to the Pool: {{ toPool(planOf(wz)).prospects }} Prospects, {{ toPool(planOf(wz)).leads }} Leads.</div>
          <div v-for="t in tracksOf(wz)" :key="t.id" class="text-sm">Track "{{ t.title }}" goes to {{ uname(t.to) }}.</div>
          <div v-for="r in reportsOf(wz)" :key="r.id" class="text-sm">{{ uname(r.id) }} will report to {{ uname(r.to) }}.</div>
          <p class="text-xs text-ink-gray-5">Will not move: open tasks, call logs, notes and messages (they stay attributed to {{ wz.user.name }}), pending approvals (their level is treated as absent), their own requests (chain kept). The 90 and 730 day clocks of moved Prospects and Leads restart; BA clocks do not change. {{ wz.mode === 'handover' ? 'The person stays Active.' : 'The person becomes Inactive and login is blocked.' }}</p>
          <div v-if="wz.mode !== 'handover'" class="max-w-xs" :class="wz.dateOfExit && doeError(wz) && 'um-err'"><TextInput v-model="wz.dateOfExit" type="date" label="Date of Exit" required :min="wz.user.dateOfJoining || undefined" :error="wz.dateOfExit ? doeError(wz) : ''" data-testid="handover-exit-date" /></div>
          <FormControl v-model="wz.reason" label="Reason" type="textarea" required placeholder="For example: Resigned, last working day 31 Dec 2026" data-testid="handover-reason" />
        </template>
        <p v-if="wz.error" class="rounded-4 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7" data-testid="handover-error">{{ wz.error }}</p>
      </div>
      <template #actions>
        <div v-if="wz" class="flex justify-between gap-2">
          <Button label="Cancel" :disabled="wz.busy" @click="wz = null" />
          <div class="flex gap-2">
            <Button v-if="wz.step > 1" label="Back" :disabled="wz.busy" @click="back(wz)" />
            <Button v-if="wz.step < 4" variant="solid" label="Next" :disabled="!nextOk(wz)" data-testid="handover-next" @click="next(wz)" />
            <Button v-else variant="solid" theme="red" :label="wz.mode === 'handover' ? 'Confirm and hand over' : 'Confirm and deactivate'" :loading="wz.busy" :disabled="!nextOk(wz)" data-testid="handover-confirm" @click="confirmHandover(wz)" />
          </div>
        </div>
      </template>
    </Dialog>

    <RequestedBy ref="requestedByRef" />
  </div>
</template>
