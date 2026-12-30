<script setup>
// New / Edit User (Figma "Edit User", 640px): only the fields Figma marks required, plus the ones the rules depend on.
// Turning the toggle to Inactive opens the deactivation handover (the parent shows the wizard).
import { ref, computed, watch } from 'vue'
import { Dialog, Button, FormControl, Switch, TextInput, toast } from 'frappe-ui'
import { USER_TYPES, SERVER_ACCESS, RANK_LABEL, RANK_LEVEL, SWITCHES, typeOf, isNA, defaultSwitches, effectiveSwitches, managerOptions, validateProfile, FIELD_LABELS, BRANCHES_ON, NEW_ID, teamIdOf, teamOptionIds, defaultTeamOf, teamLabel, maskPan } from './rules.js'
import { screenValues } from './screens.js'
import ScreenAccess from './ScreenAccess.vue'
import DualList from './DualList.vue'
import RequestedBy from './RequestedBy.vue'
import './errors.css'

const props = defineProps({ um: { type: Object, required: true }, db: { type: Object, required: true } })
const emit = defineEmits(['saved', 'deactivate', 'reactivate'])
const um = props.um; const db = props.db; const info = um.info
const clone = (v) => JSON.parse(JSON.stringify(v))

const open = ref(false); const isNew = ref(false); const f = ref(null); const err = ref({}); const msg = ref(''); const busy = ref(false)
const orig = ref(null); const touched = ref(false); const success = ref(null)
const requestedByRef = ref(null); const showAlert = ref(false)
const alerts = computed(() => Object.entries(err.value).map(([k, m]) => ({ k, label: FIELD_LABELS[k] || k, m })))

const isSelf = computed(() => !isNew.value && f.value?.id === db.sessionUserId)
// Team (product owner, 28 Dec 2026): own team, or the team of anyone up the reports-to chain
const byId = (id) => db.userById(id)
const ownId = computed(() => f.value?.id || NEW_ID)
const allowedTeams = computed(() => (f.value ? teamOptionIds(db.users, { ...f.value, id: ownId.value }) : []))
const teamOptions = computed(() => allowedTeams.value.map((id) => ({ label: id === ownId.value ? 'Own team' : teamLabel(byId(id)), value: id })))
const teamPicked = ref(false); const droppedTeam = ref('')
// a new person follows the default for their Lead until a team is picked; for anyone, a stored team that is no longer in
// the chain after a change of Lead has to be chosen again
watch(() => [f.value?.reportsTo, f.value?.role], () => {
  const v = f.value; if (!v) return
  if (isNew.value && !teamPicked.value) { v.teamOf = defaultTeamOf(byId, { id: ownId.value === NEW_ID ? '' : ownId.value, role: v.role, reportsTo: v.reportsTo }); return }
  if (v.teamOf && !allowedTeams.value.includes(v.teamOf)) { droppedTeam.value = teamLabel(byId(v.teamOf)); v.teamOf = '' }
})
function onTeam() { teamPicked.value = true; droppedTeam.value = ''; delete err.value.teamOf }
const subTypes = computed(() => (USER_TYPES.find((t) => t.key === f.value?.type)?.ranks || []).map((r) => ({ label: RANK_LABEL[r], value: r })))
const leadOptions = computed(() => (f.value && f.value.role !== 'Admin' ? managerOptions(db.users, { ...f.value, id: f.value.id || '(new)' }).map((m) => ({ label: `${m.userId} · ${m.name} (${RANK_LABEL[m.role]})`, value: m.id })) : []))
const branchOptions = computed(() => [{ label: '-', value: '' }, ...info.branches.filter((b) => b.active || b.id === f.value?.branch).map((b) => ({ label: b.name, value: b.id }))])
const ipOptions = computed(() => info.ips.map((x) => ({ id: x.id, label: `${x.ip} · ${x.label}`, inactive: !x.active })))
const YES_NO = [{ label: 'No', value: 'No' }, { label: 'Yes', value: 'Yes' }]
const yes = (key) => computed({ get: () => (f.value?.[key] ? 'Yes' : 'No'), set: (v) => { f.value[key] = v === 'Yes' } })
const disableLogin = yes('disableLogin'); const ipCheck = yes('ipCheck')

function start(values) {
  f.value = values; err.value = {}; msg.value = ''; showAlert.value = false; touched.value = false; teamPicked.value = false; droppedTeam.value = ''; open.value = true
}
/** `reportsTo`: "Add under" from the hierarchy prefills the Lead, with the sub type one step below. */
function openNew({ reportsTo = '' } = {}) {
  isNew.value = true; orig.value = null
  const lead = db.userById(reportsTo)
  const type = lead && lead.role !== 'Admin' ? typeOf(lead.role) : 'AO'
  const ranks = USER_TYPES.find((t) => t.key === type).ranks
  const role = lead && lead.role !== 'Admin' ? [...ranks].reverse().find((r) => RANK_LEVEL[r] < RANK_LEVEL[lead.role]) || ranks[0] : ranks[0]
  start({ type, role, name: '', pan: '', mhf_id: '', employeeId: '', email: '', mobile: '', reportsTo, teamOf: defaultTeamOf(byId, { id: '', role, reportsTo }), serverAccess: 'Both', availability: 'Present', active: true,
    dateOfJoining: '', ...(BRANCHES_ON ? { branch: '' } : {}), disableLogin: false, ipCheck: false, ipAddresses: [], switches: defaultSwitches(role, info.defaults), screens: screenValues(role, {}, info.defaults) })
}
function openEdit(u) {
  isNew.value = false; orig.value = { ...clone(u), teamOf: teamIdOf(byId, u) }
  start({ ...clone(u), teamOf: orig.value.teamOf, type: typeOf(u.role), serverAccess: u.serverAccess || 'Both', availability: u.availability || 'Present', switches: effectiveSwitches(u, info.defaults), screens: screenValues(u.role, u.overrides, info.defaults) })
}
defineExpose({ openNew, openEdit })

function onType() { f.value.role = USER_TYPES.find((t) => t.key === f.value.type).ranks[0]; onSubType() }
function onSubType() {
  const r = f.value.role
  f.value.switches = defaultSwitches(r, info.defaults) // a new sub type starts from its defaults (B2B_09 §9.2)
  f.value.screens = screenValues(r, {}, info.defaults)
  touched.value = false
  if (r === 'Admin') f.value.reportsTo = null
  else if (f.value.reportsTo && !leadOptions.value.some((m) => m.value === f.value.reportsTo)) f.value.reportsTo = ''
}
function setAccess(key, v) { touched.value = true; if (key.startsWith('scr:')) f.value.screens[key] = v; else f.value.switches[key] = v }
function restore({ switches }) { touched.value = true; f.value.switches = switches; f.value.screens = screenValues(f.value.role, {}, info.defaults) }

function onActive(v) {
  if (isNew.value || isSelf.value || v === !!orig.value.active) return
  const u = db.userById(f.value.id); open.value = false
  emit(v ? 'reactivate' : 'deactivate', u)
}

async function save(andNew = false) {
  err.value = {}; msg.value = ''; showAlert.value = false
  const v = f.value
  v.pan = String(v.pan || '').trim().toUpperCase()
  const all = validateProfile(v, db.users, isNew.value ? null : v.id, { branches: info.branches, today: um.today() })
  const changed = (k) => String(orig.value?.[k] ?? '') !== String(v[k] ?? '')
  // old records may lack some fields: only what is changed is checked
  const e = Object.fromEntries(Object.entries(all).filter(([k]) => isNew.value || changed(k) || (k === 'ipAddresses' && changed('ipCheck')) || (k === 'dateOfJoining' && changed('role')) || (k === 'teamOf' && changed('reportsTo'))))
  if (Object.keys(e).length) { err.value = e; msg.value = 'Please correct the highlighted fields.'; return }
  const sw = {}; for (const k of ['dms', ...SWITCHES.map((s) => s.key)]) sw[k] = isNA(v.role, k) ? false : !!v.switches[k]
  const roleChanged = !isNew.value && orig.value.role !== v.role
  const requestedBy = await requestedByRef.value.ask() // BO-UC 5: saved only after this popup; Cancel returns to the form
  if (!requestedBy) return
  busy.value = true
  try {
    const r = await um.saveUser({ ...v, switches: { ...v.switches, ...sw } }, { isNew: isNew.value, applyDefaults: roleChanged && !touched.value, requestedBy })
    open.value = false
    if (isNew.value) success.value = { id: r.user.userId, name: r.user.name, uid: r.user.id, password: r.password, andNew }
    else { toast.success(r.changed ? 'User updated' : 'Nothing changed'); emit('saved', v.id) }
  } catch (ex) { msg.value = ex.message || String(ex) } finally { busy.value = false } // nothing was saved: the reason stays in the form
}
function closeSuccess() {
  const s = success.value; success.value = null // the password is gone with it
  if (s.andNew) openNew() // BO-UC 3.1: Save & New
  else emit('saved', s.uid)
}
</script>

<template>
  <div>
    <Dialog v-model:open="open" size="2xl" bare>
      <template #default>
        <div v-if="f" class="um-form" data-testid="user-form">
          <Dialog.Title class="border-b px-4 py-3 text-center text-xl font-semibold text-ink-gray-9">{{ isNew ? 'New User' : 'Edit User' }}</Dialog.Title>
          <Dialog.Description class="sr-only">User details, additional information and screen access privileges.</Dialog.Description>
          <div class="space-y-3 px-4 py-3">
            <div class="text-right text-sm text-ink-gray-6"><span class="text-ink-red-7">*</span> = Required Information</div>
            <div v-if="isSelf" class="rounded-4 bg-surface-amber-2 px-3 py-2 text-sm text-ink-amber-8">You cannot change your own access.</div>

            <div class="flex items-center gap-4 rounded-4 bg-surface-gray-2 px-3 py-2">
              <span class="text-base font-medium text-ink-gray-9">User Details</span>
              <Switch :model-value="!!f.active" :disabled="isNew || isSelf" aria-label="Active" data-testid="user-active" @update:model-value="onActive" />
              <span class="text-base text-ink-gray-7">{{ f.active ? 'Active' : 'Inactive' }}</span>
            </div>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FormControl class="sm:col-span-2" :model-value="isNew ? '' : f.userId" label="User ID" required disabled placeholder="Generated on save" data-testid="user-id" />
              <div :class="err.pan && 'um-err'">
                <div class="mb-1.5 text-xs text-ink-gray-5">User PAN <span class="text-ink-red-7">*</span></div>
                <!-- typed only when creating; afterwards locked and masked like every other PAN (product owner, 29 Dec 2026) -->
                <TextInput v-if="isNew" :model-value="f.pan" maxlength="10" data-testid="user-pan" @update:model-value="(v) => (f.pan = String(v).toUpperCase())" />
                <TextInput v-else :model-value="maskPan(f.pan)" disabled data-testid="user-pan" />
                <p v-if="err.pan" class="mt-1 text-sm text-ink-red-7">{{ err.pan }}</p>
              </div>
              <div :class="err.name && 'um-err'"><FormControl v-model="f.name" label="User Name" required :disabled="isSelf" :error="err.name" /></div>
              <FormControl v-model="f.type" label="User Type" type="select" required :options="USER_TYPES.map((t) => ({ label: t.label, value: t.key }))" :disabled="isSelf" @update:model-value="onType" />
              <div :class="err.role && 'um-err'"><FormControl v-model="f.role" label="User Sub Type" type="select" required :options="subTypes" :disabled="isSelf || subTypes.length < 2" :error="err.role" @update:model-value="onSubType" /></div>
              <div class="sm:col-span-2" :class="err.reportsTo && 'um-err'"><FormControl v-model="f.reportsTo" label="Lead User ID" type="select" :required="f.role !== 'Admin'" :options="[{ label: f.role === 'Admin' ? 'No one' : 'Choose...', value: '' }, ...leadOptions]" :disabled="isSelf || f.role === 'Admin'" :error="err.reportsTo" description="Same user type and a higher sub type, or an Admin. Never a person below." /></div>
              <div :class="err.dateOfJoining && 'um-err'"><TextInput v-model="f.dateOfJoining" type="date" label="Date of Joining" :required="f.type === 'AO'" :max="um.today()" :disabled="isSelf" :error="err.dateOfJoining" data-testid="user-doj" /></div>
              <div :class="err.email && 'um-err'"><FormControl v-model="f.email" label="Authorization Email" required :error="err.email" /></div>
              <div :class="err.mobile && 'um-err'"><FormControl v-model="f.mobile" label="Authorization Mobile" required :error="err.mobile" /></div>
              <div :class="err.mhf_id && 'um-err'"><FormControl v-model="f.mhf_id" label="MHF ID" required :disabled="!isNew" :error="err.mhf_id" description="MHF followed by 6 digits" /></div>
              <div :class="err.employeeId && 'um-err'"><FormControl v-model="f.employeeId" label="Employee ID" required :error="err.employeeId" /></div>
              <div :class="err.teamOf && 'um-err'" data-testid="user-team"><FormControl v-model="f.teamOf" label="Team" type="select" required :options="[{ label: 'Choose...', value: '' }, ...teamOptions]" :disabled="isSelf" :error="err.teamOf" :description="droppedTeam ? `${droppedTeam} is no longer above this person: choose again.` : 'Own team, or the team of someone above.'" @update:model-value="onTeam" /></div>
              <div :class="err.serverAccess && 'um-err'"><FormControl v-model="f.serverAccess" label="Server access" type="select" required :options="SERVER_ACCESS" :disabled="isSelf" :error="err.serverAccess" /></div>
            </div>

            <div class="rounded-4 bg-surface-gray-2 px-3 py-2 text-base font-medium text-ink-gray-9">Additional Information</div>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div v-if="BRANCHES_ON" :class="err.branch && 'um-err'"><FormControl v-model="f.branch" label="Branch" type="select" :options="branchOptions" :error="err.branch" /></div>
              <div :class="err.disableLogin && 'um-err'"><FormControl v-model="disableLogin" label="Disable Login" type="select" required :options="YES_NO" :disabled="isSelf" :error="err.disableLogin" /></div>
              <div class="sm:col-span-2" :class="err.ipCheck && 'um-err'"><FormControl v-model="ipCheck" label="IP Check" type="select" required :options="YES_NO" :disabled="isSelf" :error="err.ipCheck" /></div>
              <!-- IP Check is stored and shown here; refusing a sign-in from another address is the job of the production login server -->
              <div v-if="f.ipCheck" class="sm:col-span-2" :class="err.ipAddresses && 'um-err'">
                <div class="mb-1 text-xs text-ink-gray-5">IP Address <span class="text-ink-red-7">*</span></div>
                <DualList v-model="f.ipAddresses" :options="ipOptions" :disabled="isSelf" />
                <p v-if="!info.ips.length" class="mt-1 text-sm text-ink-gray-5">No IP addresses yet. Add them on the IP Addresses tab.</p>
                <p v-if="err.ipAddresses" class="mt-1 text-sm text-ink-red-7">{{ err.ipAddresses }}</p>
              </div>
            </div>

            <div class="rounded-4 bg-surface-gray-2 px-3 py-2 text-base font-medium text-ink-gray-9">Screen Access Privileges</div>
            <ScreenAccess :role="f.role" :switches="f.switches" :screens="f.screens" :table="info.defaults" :server-access="f.serverAccess" :readonly="isSelf" @set="setAccess" @restore="restore" />
          </div>
          <div class="sticky bottom-0 border-t bg-surface-gray-1 px-4 py-3">
            <p v-if="msg" class="mb-2 text-center text-sm text-ink-red-7" data-testid="user-save-error">{{ msg }}</p>
            <div class="flex items-center justify-center gap-3">
              <!-- BO-UC 3.1: every missing or invalid field, next to Cancel -->
              <div v-if="alerts.length" class="group relative">
                <Button theme="red" icon="lucide-triangle-alert" :label="`Alert: ${alerts.length} field(s) to correct`" data-testid="user-alert" @click="showAlert = !showAlert" />
                <div class="absolute bottom-full left-0 z-10 w-72 pb-2 group-hover:block" :class="showAlert ? 'block' : 'hidden'">
                  <ul class="max-h-60 space-y-1 overflow-auto rounded-6 border bg-surface-base p-3 text-sm text-ink-gray-8 shadow-sm" data-testid="user-alert-list">
                    <li v-for="a in alerts" :key="a.k"><b class="font-medium">{{ a.label }}:</b> {{ a.m }}</li>
                  </ul>
                </div>
              </div>
              <Button label="Cancel" @click="open = false" />
              <Button variant="solid" label="Save" :loading="busy" :disabled="isSelf" data-testid="user-save" @click="save(false)" />
              <Button v-if="isNew" label="Save & New" :disabled="busy" data-testid="user-save-new" @click="save(true)" />
            </div>
          </div>
        </div>
      </template>
    </Dialog>

    <Dialog :model-value="!!success" title="User ID Success" size="md" @update:model-value="(v) => { if (!v && success) closeSuccess() }">
      <div v-if="success" class="space-y-2 text-base text-ink-gray-8" data-testid="user-success">
        <p>User ID: <b class="tabular">{{ success.id }}</b> Password: <b class="select-all font-mono">{{ success.password }}</b></p>
        <p>User ID has been successfully created. The same information has been sent to the authorization Email Id.</p>
        <p class="text-sm text-ink-gray-5">The email is simulated in this demo. The password is shown only now.</p>
      </div>
      <template #actions><div class="flex justify-center"><Button variant="solid" label="Close" data-testid="user-success-close" @click="closeSuccess" /></div></template>
    </Dialog>

    <RequestedBy ref="requestedByRef" />
  </div>
</template>

<style>
/* Figma: the form is 640px wide; `overflow: clip` lets the footer stay in view while the page scrolls */
.dialog-content:has(.um-form) { max-width: 640px; overflow: clip; }
</style>
