<script setup>
// Learning tab of a record (B2B_08 §2.2, §9.1, §11): the person's tracks (current step, each step's status and score),
// Enrol in a track, Pause / End, and the WhatsApp opt-out from L&D. Product update opt-ins are not here: they are lists in
// Broadcasts, recorded and removed from the record's "Broadcast lists" panel.
import { ref, computed } from 'vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import { fmtDate, fmtDateTime } from '../format.js'
import { ENROL_TONE } from './rules.js'
import LndPill from './LndPill.vue'
import EnrolmentDetail from './EnrolmentDetail.vue'
const props = defineProps({ lnd: Object, client: Object, readonly: Boolean })
const L = props.lnd
const c = computed(() => props.client)
const list = computed(() => L.enrolmentsOfClient(c.value.id).sort((a, b) => b.enrolledAt - a.enrolledAt))
const person = computed(() => c.value.members?.[0])
const optedOut = computed(() => person.value?.waOptOut || null)
const tracks = computed(() => L.db().lndTracks.filter((t) => L.canEnrolOn(t) && !L.enrolBlock(t, c.value)))
const canAct = computed(() => !props.readonly || L.isAdmin() || L.isLnd())
const trackOf = (en) => L.trackById(en.trackId)
const userName = (id) => L.db().userById(id)?.name || 'System'
const open = ref({}) // enrolment id -> expanded
const run = (fn, ok) => { try { fn(); if (ok) toast.success(ok); return true } catch (e) { toast.error(e.message); return false } }

const pick = ref({ open: false, id: '' })
const enrolIt = () => { run(() => { const r = L.enrol(pick.value.id, [c.value.id]); if (r.skipped.length) throw new Error(r.skipped[0].reason) }, 'Enrolled. The first step is sent at the next allowed time (9 AM to 8 PM).'); pick.value.open = false }

// WhatsApp opt-out from L&D: a new opt-in needs a connected call
const calls = computed(() => L.connectedCalls(c.value.id))
const canRecord = computed(() => !props.readonly && !L.isLnd()) // owner, seniors, Admin (the service checks again)
const callOptions = computed(() => [{ label: 'Choose the connected call…', value: '' }, ...calls.value.map((x) => ({ label: `${fmtDateTime(x.at)} · ${x.subStatus || 'Connected'} (${x.id})`, value: x.id }))])
const optIn = ref({ open: false, callId: '' })
function doOptIn() { run(() => L.recordWaOptIn(c.value.id, optIn.value.callId), 'New WhatsApp opt-in recorded'); optIn.value.open = false }
</script>
<template>
  <div class="space-y-6 p-5" data-testid="learning-tab">
    <section>
      <div class="mb-2 flex items-center justify-between">
        <h3 class="text-lg font-medium text-ink-gray-8">Learning tracks</h3>
        <Button v-if="canAct && tracks.length" variant="solid" icon-left="lucide-graduation-cap" label="Enrol in a track" data-testid="learning-enrol" @click="pick = { open: true, id: tracks[0].id }" />
      </div>
      <p v-if="optedOut" class="mb-2 rounded-4 bg-surface-red-1 p-2 text-sm text-ink-red-7" data-testid="wa-optout">Opted out of WhatsApp messages from L&amp;D on {{ fmtDate(optedOut.at) }} ({{ optedOut.source }}). Nothing is sent to this person.
        <button v-if="canRecord" class="ml-2 underline" @click="optIn = { open: true, callId: calls[0]?.id || '' }">Record a new opt-in</button></p>
      <div v-for="en in list" :key="en.id" class="mb-3 rounded-6 border" data-testid="learning-enrolment">
        <button class="flex w-full items-center gap-3 p-3 text-left" @click="open[en.id] = !open[en.id]">
          <span :class="open[en.id] ? 'lucide-chevron-down' : 'lucide-chevron-right'" class="size-4 text-ink-gray-5" />
          <span class="flex-1 truncate font-medium text-ink-gray-9">{{ trackOf(en)?.title }} <span class="text-sm font-normal text-ink-gray-5">v{{ en.trackVersion }} · enrolled {{ fmtDate(en.enrolledAt) }} by {{ userName(en.enrolledBy) }}</span></span>
          <span class="text-sm text-ink-gray-6">{{ L.progressOf(en).done }} of {{ L.progressOf(en).total }} steps</span>
          <LndPill :text="en.status" :tone="ENROL_TONE[en.status]" />
        </button>
        <div v-if="open[en.id]" class="border-t p-3"><EnrolmentDetail :lnd="lnd" :enrolment="en" /></div>
      </div>
      <p v-if="!list.length" class="rounded-4 bg-surface-gray-1 p-4 text-center text-sm text-ink-gray-5">Not enrolled in any track.</p>
      <p v-else-if="list.some((x) => x.status === 'Completed')" class="text-xs text-ink-gray-5">A completion badge is an internal sign that a course was finished in DMS. It is not a certificate. Exam results are only recorded through the NISM certificate fields on the Data tab.</p>
    </section>

    <Dialog v-model:open="pick.open" title="Enrol in a track" size="md">
      <FormControl v-model="pick.id" label="Published track" type="select" :options="tracks.map((t) => ({ label: t.title, value: t.id }))" data-testid="learning-track" />
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="pick.open = false" /><Button variant="solid" label="Enrol" data-testid="learning-enrol-go" @click="enrolIt" /></div></template>
    </Dialog>
    <Dialog v-model:open="optIn.open" title="Record a new WhatsApp opt-in" size="md">
      <FormControl v-model="optIn.callId" label="Connected call in which the person agreed" type="select" :options="callOptions" />
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="optIn.open = false" /><Button variant="solid" label="Save" @click="doOptIn" /></div></template>
    </Dialog>
  </div>
</template>
