<script setup>
// "Create Call Log" (Fig 7637 / 7704 / 14548; D04 §5; CALL-003..008, CALL-013, CALL-014).
// Opens automatically after a connected call and cannot be dismissed until saved.
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { Dialog, Button, FormControl, toast, dialog } from 'frappe-ui'
import { useDb } from '@/stores/db'
import { CALL_OUTCOMES, MEET_CALL_OUTCOMES } from '@/data/masters'
import { saveCallLog, needsEvent, cancelPendingLog } from '@/services/calls'
import { callMeetChoices, applyCallMeetOutcome, callbackProblem, callbackChoices, personRegisteredFor, callPersonKey, addToBulkMeet, bulkMeetEventOf, refreshMeets } from '@/services/meetings'
import { MEET_CALL_RESPONSE, MEET_CALL_RESPONSES, dayMonth } from '@mh/core-ui/meet/bulk.js'
import { groupSessions } from '@mh/core-ui/meet/recurrence.js' // recurring 1-Many meets: product owner 28 Dec 2026
import { fullName } from '@/services/lifecycle'
import { fmtDuration } from '@/utils/format'
import EventModal from './EventModal.vue'

const db = useDb(); const router = useRouter()
const p = computed(() => db.pendingLog)
const open = computed({ get: () => !!p.value && !eventOpen.value, set: () => {} })
const client = computed(() => (p.value ? db.clientById(p.value.clientId) : null))
const f = ref({ outcome: '', about: false, meetId: '', clientName: '', comment: '', response: '', cbDate: '', cbTime: '' })
const error = ref('')
// a call about a bulk meet (product owner, 28 Dec 2026: any call can be about a bulk meet, as in the earlier B2B version): a tick offered while there is a meet to
// choose, already on when the family is in a meet from 5 days before to 3 days after it. Ticked, the outcome is "Bulk meet"
const meetChoices = computed(() => (client.value ? callMeetChoices(client.value) : null))
watch(p, (v) => {
  if (!v) return
  refreshMeets()
  f.value = { outcome: '', about: !!meetChoices.value?.preTick, meetId: meetChoices.value?.defaultId || '', clientName: v.personName || '', comment: '', response: '', cbDate: '', cbTime: '' }
  error.value = ''
}, { immediate: true })
watch(meetChoices, (l) => { if (l && !l.meets.some((m) => m.meetId === f.value.meetId)) f.value.meetId = l.defaultId })
const outcomes = computed(() => (client.value ? CALL_OUTCOMES[client.value.stage] || CALL_OUTCOMES.Prospect : []))
const aboutMeet = computed(() => f.value.about && !!meetChoices.value)
const meet = computed(() => meetChoices.value?.meets.find((m) => m.meetId === f.value.meetId) || null)
// a recurring meet is one choice; its date is asked next, the next upcoming session first (product owner 28 Dec 2026)
const meetGroups = computed(() => groupSessions(meetChoices.value?.meets || []))
const groupOf = computed(() => meetGroups.value.find((g) => g.meets.some((m) => m.meetId === f.value.meetId)) || null)
const meetOptions = computed(() => meetGroups.value.map((g) => ({ label: g.meets[0].seriesId ? `${g.meets[0].topic} · recurring` : `${g.meets[0].topic} · ${dayMonth(g.meets[0].start)}`, value: g.key })))
const meetKey = computed({ get: () => groupOf.value?.key || '', set: (key) => { f.value.meetId = meetGroups.value.find((g) => g.key === key)?.meets[0].meetId || '' } })
const dateOptions = computed(() => (groupOf.value?.meets || []).map((m) => ({ label: dayMonth(m.start), value: m.meetId })))
const outcomeSaved = computed(() => (aboutMeet.value ? MEET_CALL_OUTCOMES.bulkMeet : f.value.outcome))
const names = computed(() => (client.value ? [...client.value.members.map(fullName), 'Others'] : []))
const isNext = computed(() => needsEvent(outcomeSaved.value))
// B2B_07 §9.2: a call about a meet also asks the person's Response; "Call back later" asks when (required, future, office hours)
const callbackAt = computed(() => (f.value.cbDate && f.value.cbTime ? new Date(`${f.value.cbDate}T${f.value.cbTime}`).getTime() : NaN))
const askCallback = computed(() => aboutMeet.value && f.value.response === MEET_CALL_RESPONSE.callback)
const eventOpen = ref(false)
// "Already registered" only when the picked person already has an active registration for this meet; otherwise greyed out
const registered = computed(() => !!client.value && !!meet.value && personRegisteredFor(client.value, f.value.clientName, meet.value.meetId))
const responseOptions = computed(() => MEET_CALL_RESPONSES.map((r) => (r === MEET_CALL_RESPONSE.already && !registered.value ? { label: r, value: r, disabled: true, title: 'Not registered yet' } : { label: r, value: r })))
watch(registered, (v) => { if (!v && f.value.response === MEET_CALL_RESPONSE.already) f.value.response = '' })
// quick call-back choices, recomputed as time passes so a choice that is no longer valid disappears
const nowTs = ref(Date.now()); let timer = null
onMounted(() => { timer = setInterval(() => { nowTs.value = Date.now() }, 30000) })
onBeforeUnmount(() => clearInterval(timer))
const choices = computed(() => (askCallback.value ? callbackChoices(meet.value, nowTs.value) : []))
const two = (n) => String(n).padStart(2, '0')
function pickChoice(c) { const d = new Date(c.at); f.value.cbDate = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; f.value.cbTime = `${two(d.getHours())}:${two(d.getMinutes())}` }

function validate() {
  if (aboutMeet.value && !meet.value) return 'Bulk meet is mandatory.'
  if (!outcomeSaved.value) return 'Call Outcome is mandatory.'
  if (!f.value.clientName) return 'BA Name is mandatory.'
  if (!f.value.comment.trim()) return 'Comment is mandatory on every connected call.'
  if (aboutMeet.value && !f.value.response) return 'Response is mandatory on a call about a meet.'
  if (askCallback.value) return callbackProblem(callbackAt.value, meet.value)
  return ''
}
function primaryAction() {
  error.value = validate(); if (error.value) return
  if (isNext.value) { eventOpen.value = true; return } // CALL-013: event required before save
  finish()
}
const saving = ref(false)
async function finish() {
  try {
    const stageBefore = client.value.stage
    const id = client.value.id; const c = client.value
    // read before saving: these go with the pending log
    const about = aboutMeet.value; const chosen = about ? meet.value : null
    const outcome = outcomeSaved.value
    const response = about ? f.value.response : null; const cb = askCallback.value ? callbackAt.value : null
    const memberKey = callPersonKey(c, f.value.clientName)
    // a family not yet in the chosen meet is added to it first; if that is refused, nothing is saved
    if (chosen && !bulkMeetEventOf(chosen.meetId, id)) {
      saving.value = true
      const a = await addToBulkMeet({ clientId: id, meetId: chosen.meetId })
      saving.value = false
      if (!a.ok && a.code !== 'ALREADY_ADDED') { error.value = a.message; return }
    }
    const r = saveCallLog({ outcome, clientNameSel: f.value.clientName, comment: f.value.comment, meetId: chosen?.meetId || null, meetResponse: response, meetCallbackAt: cb })
    toast.success('Call log saved')
    if (chosen) {
      // the bulk meet next: open the family's Bulk Meet card to register them and send the link
      saving.value = true
      const m = await applyCallMeetOutcome(c, outcome, { meetId: chosen.meetId, response, memberKey, callbackAt: cb })
      saving.value = false
      if (!m.ok) { toast.error(m.message); return }
      if (m.event) { router.replace({ path: `/record/${id}`, query: { tab: 'events', event: m.event.id } }).catch(() => {}); return }
    }
    if (r.converted) toast.success(`Record converted to ${r.converted}`)
    if (r.offerDeal) {
      dialog.confirm({ title: 'Create Deal?', message: 'The Registered BA is interested. Do you want to create a deal now?', confirmLabel: 'Create Deal', onConfirm: () => router.push({ path: `/record/${id}`, query: { tab: 'deals', createDeal: '1' } }) })
    }
    if (stageBefore !== 'Pool') router.replace({ path: `/record/${id}`, query: { tab: 'calls' } }).catch(() => {})
  } catch (e) { error.value = e.message }
}
function onEventCreated() { eventOpen.value = false; finish() }
function onEventCancel() { eventOpen.value = false } // stays in the call-log pop-up (D04 §5.4)
</script>
<template>
  <Dialog v-model:open="open" :dismissible="false" :show-close-button="false" size="xl">
    <template #title><h3 class="text-xl font-semibold text-ink-gray-9">Create Call Log</h3></template>
    <div v-if="p" class="space-y-4">
      <div class="grid grid-cols-2 gap-4">
        <FormControl label="Call Type" required :model-value="p.direction" disabled />
        <FormControl label="Mobile Number" required :model-value="p.mobile" disabled />
        <FormControl label="Call Duration" :model-value="fmtDuration(p.duration)" disabled />
        <FormControl label="Call Status" required model-value="Connected" disabled :description="p.manual ? 'Logged manually' : 'Set by the phone system'" />
        <div v-if="meetChoices" class="col-span-2" data-testid="call-about-meet">
          <FormControl v-model="f.about" type="checkbox" label="This call is about a bulk meet" />
        </div>
        <div v-if="aboutMeet" class="col-span-2">
          <FormControl v-model="meetKey" label="Bulk meet" type="select" required :options="meetOptions" placeholder="Select bulk meet" data-testid="call-meet-pick" />
          <FormControl v-if="groupOf?.meets[0].seriesId" v-model="f.meetId" class="mt-2" label="Date" type="select" required :options="dateOptions" data-testid="call-meet-date" />
        </div>
        <FormControl v-if="!aboutMeet" v-model="f.outcome" label="Call Outcome" type="select" required :options="outcomes" placeholder="Select outcome" data-testid="call-outcome" />
        <FormControl v-if="aboutMeet" v-model="f.response" label="Response" type="select" required :options="responseOptions" placeholder="Select response" data-testid="call-meet-response">
          <template #item-label="{ item }"><div class="truncate leading-tighter" :title="item.title">{{ item.label }}<span v-if="item.disabled" class="ml-1 text-ink-gray-5">(Not registered yet)</span></div></template>
        </FormControl>
      </div>
      <div v-if="askCallback" class="flex flex-wrap items-center gap-2" data-testid="call-callback-choices">
        <span class="text-sm text-ink-gray-6">Quick choices</span>
        <Button v-for="c in choices" :key="c.label" size="sm" :variant="c.at === callbackAt ? 'solid' : 'subtle'" :label="c.label" @click="pickChoice(c)" />
        <span v-if="!choices.length" class="text-sm text-ink-gray-5">None right now. Pick a date and time below.</span>
      </div>
      <div v-if="askCallback" class="grid grid-cols-2 gap-4" data-testid="call-callback">
        <FormControl v-model="f.cbDate" label="Call back on" type="date" required data-testid="call-callback-date" />
        <FormControl v-model="f.cbTime" label="Call back at" type="time" required description="Office hours, 9:30 am to 6:30 pm IST" data-testid="call-callback-time" />
      </div>
      <div class="border-t pt-4">
        <FormControl v-model="f.clientName" label="BA Name" type="select" required :options="names" placeholder="Select Client" />
      </div>
      <FormControl v-model="f.comment" label="Comment" type="textarea" required :rows="3" placeholder="Enter discussion notes..." />
      <p v-if="error" class="text-sm text-ink-red-7">{{ error }}</p>
    </div>
    <template #actions>
      <div class="flex justify-end gap-2">
        <!-- a manually logged call can be abandoned; a real call's log cannot (CALL-003) -->
        <Button v-if="p?.manual" label="Cancel" @click="cancelPendingLog" />
        <Button variant="solid" :label="isNext ? 'Next' : 'Save'" :loading="saving" data-testid="call-log-save" @click="primaryAction" />
      </div>
    </template>
  </Dialog>
  <EventModal v-if="client" v-model:open="eventOpen" :client-id="client.id" after-call :dismissible="false" @created="onEventCreated" @cancel="onEventCancel" />
</template>
