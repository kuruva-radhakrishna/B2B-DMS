<script setup>
// Enrolments (B2B_08 §6, §9.4): every enrolment the signed-in user may see (L&D Lead and Admin: all; an L&D Trainer: the
// tracks they run; an RM or senior: their own people). Click a row for the steps, replies and actions.
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import { fmtDate } from '../format.js'
import { ENROLMENT_STATUSES, ENROL_TONE, STEP_TONE } from './rules.js'
import LndPill from './LndPill.vue'
import EnrolmentDetail from './EnrolmentDetail.vue'
import EnrolDialog from './EnrolDialog.vue'
const props = defineProps({ lnd: Object })
const L = props.lnd
const route = useRoute(); const router = useRouter()
const status = ref(route.query.status || ''); const trackId = ref(route.query.track || ''); const q = ref('')
const mine = computed(() => L.visibleEnrolments())
const trackOptions = computed(() => [{ label: 'Every track', value: '' }, ...L.db().lndTracks.map((t) => ({ label: t.title, value: t.id }))])
// a number on the Dashboard opens exactly its enrolments (?ids=...&from=...), with a removable "From Dashboard" chip (DASH-002)
const idSet = computed(() => (route.query.ids ? new Set(String(route.query.ids).split(',').filter(Boolean)) : null))
const fromLabel = computed(() => route.query.from || '')
const clearFrom = () => router.replace({ query: { ...route.query, ids: undefined, from: undefined } })
const rows = computed(() => mine.value.filter((e) => (!idSet.value || idSet.value.has(e.id)) && (!status.value || e.status === status.value) && (!trackId.value || e.trackId === trackId.value) && L.personName(e).toLowerCase().includes(q.value.toLowerCase()))
  .sort((a, b) => b.enrolledAt - a.enrolledAt))
const counts = computed(() => Object.fromEntries(ENROLMENT_STATUSES.map((s) => [s, mine.value.filter((e) => e.status === s).length])))
const userName = (id) => L.db().userById(id)?.name || '-'
const ownerOf = (e) => userName(L.db().clientById(e.clientId)?.assignedTo)
const trackOf = (e) => L.trackById(e.trackId)
const stepText = (e) => { const i = L.currentIndex(e); return i < 0 ? 'All steps done' : `Step ${i + 1}: ${L.stepDef(e, i)?.title}` }
const stepStatus = (e) => { const i = L.currentIndex(e); return i < 0 ? '' : e.steps[i].status }
const openId = computed({ get: () => route.query.enrolment || null, set: (v) => router.replace({ query: { ...route.query, enrolment: v || undefined } }) })
const sel = computed(() => (openId.value ? L.db().lndEnrolments.find((e) => e.id === openId.value) : null))
function runNow() { try { L.runJobs(); toast.success('Due steps sent') } catch (e) { toast.error(e.message) } }
const pickTrack = ref({ open: false, id: '' }); const enrolOpen = ref(false)
const publishedTracks = computed(() => L.db().lndTracks.filter((t) => L.canEnrolOn(t)))
function startEnrol() { pickTrack.value = { open: true, id: publishedTracks.value[0]?.id || '' } }
function goEnrol() { pickTrack.value.open = false; enrolOpen.value = true }
</script>
<template>
  <div>
    <div class="flex flex-wrap items-center gap-2 border-b px-5 py-2.5">
      <FormControl v-model="q" class="w-64" placeholder="Search by person" data-testid="enrol-q" />
      <FormControl v-model="status" type="select" class="w-44" :options="[{ label: 'Every status', value: '' }, ...ENROLMENT_STATUSES.map((s) => ({ label: `${s} (${counts[s]})`, value: s }))]" data-testid="enrol-filter-status" />
      <FormControl v-model="trackId" type="select" class="w-64" :options="trackOptions" />
      <button v-if="idSet" type="button" class="flex items-center gap-1 rounded-full bg-surface-gray-3 px-2.5 py-1 text-sm text-ink-gray-8" data-testid="from-dashboard-chip" @click="clearFrom">From Dashboard: {{ fromLabel }} <span aria-label="Remove">×</span></button>
      <div class="flex-1" />
      <Button label="Send what is due now" icon-left="lucide-send" data-testid="run-due" @click="runNow" />
      <Button v-if="publishedTracks.length" variant="solid" icon-left="lucide-user-plus" label="Enrol people" data-testid="enrol-people" @click="startEnrol" />
    </div>
    <table class="w-full table-fixed text-base" data-testid="enrolments-table">
      <thead class="text-left text-sm text-ink-gray-5"><tr class="border-b"><th class="w-52 py-2 pl-5 font-normal">Person</th><th class="font-normal">Track</th><th class="w-44 font-normal">Progress</th><th class="font-normal">Current step</th><th class="w-32 font-normal">Step status</th><th class="w-32 font-normal">Assigned to</th><th class="w-28 font-normal">Enrolled</th><th class="w-36 pr-5 font-normal">Status</th></tr></thead>
      <tbody>
        <tr v-for="e in rows" :key="e.id" class="cursor-pointer border-b hover:bg-surface-gray-1" data-testid="enrolment-row" @click="openId = e.id">
          <td class="truncate py-2 pl-5 pr-2 text-ink-gray-9">{{ L.personName(e) }}</td>
          <td class="truncate pr-2 text-sm text-ink-gray-7">{{ trackOf(e)?.title }} <span class="text-ink-gray-5">v{{ e.trackVersion }}</span></td>
          <td><div class="flex items-center gap-2"><div class="h-1.5 w-24 overflow-hidden rounded-full bg-surface-gray-3"><div class="h-full bg-surface-green-5" :style="{ width: L.progressOf(e).pct + '%' }" /></div><span class="text-xs text-ink-gray-6">{{ L.progressOf(e).pct }}%</span></div></td>
          <td class="truncate pr-2 text-sm text-ink-gray-7">{{ stepText(e) }}</td>
          <td><LndPill v-if="stepStatus(e)" :text="stepStatus(e)" :tone="STEP_TONE[stepStatus(e)]" /></td>
          <td class="truncate text-sm text-ink-gray-7">{{ ownerOf(e) }}</td>
          <td class="text-sm text-ink-gray-7">{{ fmtDate(e.enrolledAt) }}</td>
          <td class="pr-5"><LndPill :text="e.status" :tone="ENROL_TONE[e.status]" /></td>
        </tr>
      </tbody>
    </table>
    <p v-if="!rows.length" class="py-16 text-center text-base text-ink-gray-5">No enrolments to show.</p>

    <Dialog :model-value="!!sel" :title="sel ? `${L.personName(sel)} · ${trackOf(sel)?.title}` : ''" size="4xl" @update:model-value="(v) => { if (!v) openId = null }">
      <EnrolmentDetail v-if="sel" :lnd="lnd" :enrolment="sel" />
      <template #actions><div class="flex justify-between"><router-link v-if="sel" :to="{ path: `/record/${sel.clientId}`, query: { tab: 'learning' } }" class="self-center text-sm text-ink-blue-7 hover:underline">Open the record</router-link><Button label="Close" @click="openId = null" /></div></template>
    </Dialog>
    <Dialog v-model:open="pickTrack.open" title="Enrol people: choose a track" size="md">
      <FormControl v-model="pickTrack.id" label="Published track" type="select" :options="publishedTracks.map((t) => ({ label: t.title, value: t.id }))" data-testid="enrol-track" />
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="pickTrack.open = false" /><Button variant="solid" label="Next" :disabled="!pickTrack.id" @click="goEnrol" /></div></template>
    </Dialog>
    <EnrolDialog v-model:open="enrolOpen" :lnd="lnd" :track-id="pickTrack.id" />
  </div>
</template>
