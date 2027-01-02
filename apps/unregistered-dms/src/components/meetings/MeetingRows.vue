<script setup>
// Compact meeting rows inside the event pop-up (docs/MEETINGS_V3_REPORT.md; product owner, 9 Dec 2026). They sit in the pop-up's
// own label / value grid, above Description, and appear only where they mean something:
//   Video Conference · 1-1: Join (before the end); then Recording ("· Attended 41 min · rejoined once")
//   once it is over. Someone Google Meet couldn't tie to the client's email: "Client joined as guest ('Rahul M') · 32 min"
//   with Confirm it was the client / Not the client (V4 §4.2). Processing → Ready → Not available (V4 §4.3).
//   Internal meeting on Google Meet: Link (before the end); then Recording ("· 3 of 4 joined")
//   In-Person Meeting: nothing before the end; then Recording (uploaded from the system)
// The event keeps the same form before and after the meeting, with no Outcome, like every other event (product owner,
// 10 Dec 2026); the Recording row is one button that opens the Recording pop-up.
// Every meeting must have a recording (product owner, 28 Dec 2026): video meetings record by themselves and are uploaded
// only when none arrives; in-person meetings are always uploaded.
import { computed, ref, watch, onMounted } from 'vue'
import { Button, Dialog, toast } from 'frappe-ui'
import { useDb } from '@/stores/db'
import UploadRecording from '@/components/meetings/UploadRecording.vue'
import OneLinkForm from '@/components/meetings/OneLinkForm.vue'
import { canUploadRecording, canManageEvent, confirmClientJoined, setClientJoined, pullOneToOne, recordingsOf, linkStatusOf, linkStatusByPerson, meetingPeople, meetingMessageText, addMeetingLink, canCreateMeetingLink,
  isVideoMeeting, recordingNote, recordingState, recordingNeed, RECORDING_STATE_TEXT } from '@/services/meetings'
import { RECORDING_MISSING, RECORDING_NO_SHOW } from '@mh/core-ui/meet/recording.js'
import MeetStatusPill from '@mh/core-ui/meet/MeetStatusPill.vue'
import { attendedText } from '@mh/core-ui/meet/time.js'
import { guestsOf, GUEST_HINT_TEXT } from '@mh/core-ui/meet/attendance.js'
import { fullName } from '@/services/lifecycle'
import { roleLabel } from '@/utils/labels'
import { meetingKind, isOneToOne } from '@mh/core-ui/meet/rules.js'

const props = defineProps({ event: { type: Object, required: true }, autoUpload: Boolean })
// Play recording / Details: the event window widens and shows Recording & files beside the form (30 Dec 2026: no second pop-up)
const emit = defineEmits(['recording'])
const db = useDb()
const kind = computed(() => meetingKind(props.event))
const internal = computed(() => kind.value === 'internal')
const link = computed(() => (isVideoMeeting(props.event) ? props.event.meeting : null)) // Google Meet: 1-1 or internal
const one = computed(() => (isOneToOne(kind.value) ? props.event.meeting : null))
const after = computed(() => props.event.end <= Date.now() || !!props.event.meeting?.attendance)
const show = computed(() => ['in_person', 'one_now', 'one_later', 'legacy', 'internal'].includes(kind.value))
const att = computed(() => link.value?.attendance || null)
// an internal meeting: how many of the invited joined (the names are in the Recording pop-up)
const joinedCount = computed(() => { const ids = props.event.attendees || []; return `${ids.filter((id) => att.value?.internal?.[id]).length} of ${ids.length} joined` })
const canWork = computed(() => canManageEvent(props.event) && !props.event.cancelled)
// who joins as a co-host: the person who made it and every colleague on it. The meeting's one main host is the company's
// Google account (the meeting service); nobody from the DMS is "host" (product owner, 21 Dec 2026)
const cohost = computed(() => props.event.createdBy === db.sessionUserId || (props.event.attendees || []).includes(db.sessionUserId))
// Recording: one button; the player, who joined and the in-person upload are in the Recording pop-up
const recs = computed(() => recordingsOf({ eventId: props.event.id }).filter((r) => !r.hidden))
const upload = computed(() => canUploadRecording(props.event))
const need = computed(() => recordingNeed(props.event))
const recNote = computed(() => recordingNote(props.event))
// a Google Meet meeting: Processing (usually within an hour) → Ready → Not available (then it can be uploaded)
const recState = computed(() => (link.value ? recordingState({ event: props.event }) : null))
// product owner, 30 Dec 2026 ("what's the use of a second pop-up?"): Upload recording opens the file picker right here and shows
// the progress in the row; the Recording pop-up is for playing and details only. From the missing-recording notification the
// picker opens by itself (autoUpload).
const showRec = (autoplay) => emit('recording', { autoplay })
const mins = (sec) => (sec >= 3600 ? `${Math.floor(sec / 3600)} h ${Math.round((sec % 3600) / 60)} min` : `${Math.max(1, Math.round(sec / 60))} min`)
const recLabel = computed(() => (recs.value.length > 1 ? `Play recordings (${recs.value.length})` : recs.value[0]?.duration ? `Play recording · ${mins(recs.value[0].duration)}` : 'Play recording'))
onMounted(() => { if (link.value && props.event.start < Date.now() && !link.value.attendance) pullOneToOne(props.event) })

// V3 §7: the Send meeting link composer opens here; the row shows how the link went (updates live)
const composer = ref(false)
const client = computed(() => db.clientById(props.event.clientId))
// Send link / Send again (product owner, 21 Dec 2026): the approved meeting message on WhatsApp, email or both, to the number
// and email picked from the person's own; Send again starts from where it went last time (OneLinkForm)
function send() { if (client.value) composer.value = true }
const people = computed(() => (one.value && client.value ? meetingPeople(props.event).map((k) => client.value.members.find((m) => m.key === k)).filter(Boolean) : []))
async function copyMessage() {
  try { const t = meetingMessageText(client.value, one.value.clientMemberKey, props.event.id); try { await navigator.clipboard.writeText(t) } catch { /* plain http */ } toast.success('Message copied') } catch (e) { toast.error(e.message) }
}
// an older Video Conference without a link (9 Dec 2026)
const legacyOpen = computed(() => kind.value === 'legacy' && !after.value && canWork.value && canCreateMeetingLink())
const making = ref(false)
async function makeLink() { making.value = true; const r = await addMeetingLink(props.event); making.value = false; if (!r.ok) toast.error(r.message); else toast.success('Meeting link created') }
const linkParts = computed(() => linkStatusOf(props.event))
// a meeting with several people of the family: the status per person, and Send again only once everyone has had it
const byPerson = computed(() => (one.value && client.value && people.value.length > 1 ? linkStatusByPerson(props.event, client.value) : []))
const allSent = computed(() => (byPerson.value.length ? byPerson.value.every((x) => x.parts.length) : linkParts.value.length > 0))
function join() { window.open(link.value.meetLink, '_blank', 'noopener') }
// After the meeting (product owner, 31 Dec 2026): everyone who was on it and how long each attended (Google Meet), and the
// meeting is Done unless the client didn't join. When Google Meet couldn't tell (in person, or no attendance) the RM can mark
// "Client didn't join" and undo it.
const clientKind = computed(() => ['in_person', 'one_now', 'one_later', 'legacy'].includes(kind.value))
const ended = computed(() => after.value) // a meeting that ended early too: Google Meet's attendance is in (2 Jan 2027)
const manual = computed(() => (typeof props.event.meeting?.clientJoined === 'boolean' ? props.event.meeting.clientJoined : null))
const canMark = computed(() => ended.value && clientKind.value && !att.value?.client)
const minText = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`)
// "34 / 40 min": the minutes added up over every session, of the meeting's length (31 Dec 2026)
const ofLen = (m) => (att.value?.length ? `${m} / ${att.value.length} min` : minText(m))
const hhmm = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
const openSessions = ref(new Set())
const toggleSessions = (k) => { const s = new Set(openSessions.value); s.has(k) ? s.delete(k) : s.add(k); openSessions.value = s }
const TONE = { green: 'bg-surface-green-1 text-ink-green-7', amber: 'bg-surface-amber-1 text-ink-amber-8', gray: 'bg-surface-gray-2 text-ink-gray-7' }
const participants = computed(() => {
  const e = props.event; const a = att.value; const inPerson = kind.value === 'in_person'
  const list = []
  if (clientKind.value) {
    const name = (client.value && fullName(client.value)) || (e.clientNames || [])[0] || 'Client'
    const c = a?.client; let text; let off = false
    if (c?.joined === true) text = `Attended ${ofLen(c.minutes)}` + (c.match === 'phone' ? ` · dialled in (${c.displayName})` : c.match !== 'email' && c.displayName ? ` · as '${c.displayName}'` : '')
    else if (c?.joined === false) { text = "Didn't join"; off = true }
    else if (c) { text = 'Not confirmed yet: which guest is the client?'; off = true }
    else if (manual.value === false) { text = "Didn't join"; off = true }
    else text = inPerson ? 'In person' : 'No attendance from Google Meet'
    const badge = !c || c.joined === false ? null : c.match === 'email' ? { text: 'Verified match', tone: 'green', title: 'Joined with the email on the DMS record' } : c.match === 'phone' ? { text: 'Verified match', tone: 'green', title: "The dial-in number matches the client's mobile" } : c.match === 'remembered' ? { text: 'Known from an earlier meeting', tone: 'green' } : c.joined === true ? { text: 'Confirmed by the RM', tone: 'gray' } : null
    const sync = (one.value?.contactSync || [])[0]
    list.push({ key: 'client', name, role: 'Client', text, off, badge, sessions: c?.joined === true ? c.sessions || [] : [], sync: sync?.email ? sync : null })
  }
  for (const id of [...new Set([e.createdBy, ...(e.attendees || [])])].filter(Boolean)) {
    const m = a?.internal?.[id]
    list.push({ key: id, name: db.userById(id)?.name || id, role: roleLabel(db.userById(id)?.role) || '', /* B2B wording: RM, not IS */ text: typeof m === 'number' ? (m > 0 ? ofLen(m) : "Didn't join") : inPerson ? 'In person' : '', off: m === 0, sessions: a?.internalSessions?.[id] || [] })
  }
  // everyone else from outside (31 Dec 2026): another account of the client, someone with them, a dial-in. The one confirmed as
  // the client is shown on the client's line.
  for (const g of guests.value) {
    const badge = g.anonymous ? { text: 'Unverified guest (no Google login)', tone: 'amber' } : g.email ? { text: 'Email not in contacts', tone: 'amber', title: g.email } : null
    list.push({ key: g.key, name: g.displayName, role: 'Guest', text: ofLen(g.minutes), hint: GUEST_HINT_TEXT[g.hint] || '', guest: g, badge, email: g.email, sessions: g.sessions || [] })
  }
  return list
})
const guests = computed(() => { const a = att.value; if (!a || !clientKind.value) return []; return guestsOf(a).filter((g) => !(a.client?.joined === true && g.key === a.client.guestKey)) })
function answer(v) { const r = setClientJoined(props.event, v); if (!r.ok) toast.error(r.message) }
function clientYes(v, key) {
  const r = confirmClientJoined(props.event, v, key); if (!r.ok) return toast.error(r.message)
  const s = r.emailSaved
  if (s === 'added') toast.success("Their email was added to the client's emails and saved to Google Contacts")
  else if (s === 'pending') toast.success("Their email was sent for approval to add to the client's emails, and saved to Google Contacts")
  else if (s && s.startsWith('blocked')) toast.error(`Confirmed. The email couldn't be added: ${s.slice(9)}`)
}
const joinedText = computed(() => {
  const c = att.value?.client; if (!c) return ''
  if (c.joined === true) return `Client: ${attendedText({ minutes: c.minutes, rejoins: c.rejoins })}`
  if (c.joined === false) return c.match === 'name' ? `Client didn't join · '${c.displayName}' was not the client` : "Client didn't join"
  return `Client joined as guest ('${c.displayName}') · ${c.minutes} min`
})
</script>
<template>
  <template v-if="show && !event.cancelled">
    <!-- Google Meet: the link, until the meeting is over (opens in a new tab) -->
    <template v-if="link && !after">
      <label class="text-ink-gray-6">Link</label>
      <div class="flex min-w-0 flex-wrap items-center gap-2 text-sm" data-testid="meeting-link-row">
        <!-- no raw link here (21 Dec 2026): the client gets it from Send link, colleagues join from here. Everyone from the
             company on the meeting (who made it and the attendees) is a co-host at Google Meet (the main host is the company account), so
             they go straight in and can admit the client. Someone else who can open it (a senior, Admin) just joins. -->
        <Button size="sm" variant="solid" label="Join" icon-right="lucide-arrow-up-right" :title="cohost ? 'You join as a co-host: straight in, and you can admit the client.' : ''" data-testid="meet-join" @click="join" />
        <template v-if="one">
          <Button v-if="canWork" size="sm" variant="subtle" icon-left="lucide-send" :label="allSent ? 'Send again' : 'Send link'" data-testid="meet-send-client" @click="send" />
          <Button v-if="canWork" size="sm" variant="ghost" icon="lucide-copy" aria-label="Copy message" title="Copy message" data-testid="meet-copy-message" @click="copyMessage" />
          <span v-if="byPerson.length && linkParts.length" class="w-full text-sm" data-testid="link-status"><span class="text-ink-gray-7">Link sent</span><template v-for="x in byPerson" :key="x.key"> · <span class="text-ink-gray-8">{{ x.name }}:</span> <span v-if="!x.parts.length" class="text-ink-amber-8">not sent yet</span><template v-for="(p, i) in x.parts" :key="p.channel"><span :class="p.failed ? 'text-ink-red-7' : 'text-ink-gray-7'">{{ i ? ', ' : '' }}{{ p.channel }} {{ p.failed ? `failed (${p.status})` : String(p.status).toLowerCase() }}</span></template></template></span>
          <span v-else-if="linkParts.length" class="w-full text-sm" data-testid="link-status"><span class="text-ink-gray-7">Link sent</span><template v-for="p in linkParts" :key="p.channel"> · <span :class="p.failed ? 'text-ink-red-7' : 'text-ink-gray-7'">{{ p.channel }} {{ p.failed ? `failed (${p.status})` : String(p.status).toLowerCase() }}</span></template></span>
          <span v-if="(one.contactSync || [])[0]?.email" class="w-full text-xs text-ink-gray-5" data-testid="contact-sync">Google Contacts: {{ one.contactSync[0].status === 'synced' ? `Synced · ${one.contactSync[0].resourceName}` : 'Not synced' }}</span>
          <Dialog v-if="client" v-model:open="composer" :title="allSent ? 'Send the meeting link again' : 'Send the meeting link'" :size="people.length > 1 ? 'xl' : 'lg'">
            <OneLinkForm v-if="composer" :client="client" :event-id="event.id" @sent="composer = false" @cancel="composer = false" />
          </Dialog>
        </template>
      </div>
    </template>
    <template v-if="legacyOpen">
      <label class="text-ink-gray-6">Link</label>
      <div class="flex flex-wrap items-center gap-2 text-sm" data-testid="meeting-link-missing"><span class="text-ink-gray-6">No meeting link yet.</span><Button size="sm" variant="solid" label="Create meeting link" :loading="making" data-testid="meet-create-link" @click="makeLink" /></div>
    </template>
    <template v-if="one && !after && people.length > 1">
      <label class="text-ink-gray-6">With</label>
      <div class="text-sm text-ink-gray-8" data-testid="meeting-people">{{ people.map((m) => fullName(m)).join(' · ') }}</div>
    </template>
    <template v-if="after">
      <!-- recording: one button that opens the Recording pop-up (player, who joined, upload for in-person). The file loads
           only when Play is pressed there. Google Meet sends its own; only in-person meetings are uploaded. -->
      <label class="text-ink-gray-6">Recording</label>
      <div class="flex min-w-0 flex-wrap items-center gap-2 text-sm" data-testid="meeting-recordings">
        <Button v-if="recs.length" size="sm" icon-left="lucide-circle-play" :label="recLabel" data-testid="recording-open" @click="showRec(true)" />
        <template v-else-if="need === 'noshow'">
          <span class="text-ink-gray-6" data-testid="recording-noshow">{{ RECORDING_NO_SHOW }}</span>
          <button v-if="att" type="button" class="text-ink-gray-7 underline hover:text-ink-gray-9" data-testid="recording-open" @click="showRec(false)">Details</button>
        </template>
        <template v-else-if="recState === 'processing' && need !== 'missing'">
          <MeetStatusPill text="Processing" tone="processing" :title="RECORDING_STATE_TEXT.processing" data-testid="recording-processing" />
          <span class="min-w-0 text-ink-gray-6">It usually takes up to an hour.</span>
        </template>
        <template v-else-if="upload">
          <MeetStatusPill v-if="need === 'missing'" :text="RECORDING_MISSING" tone="failed" data-testid="recording-missing" />
          <MeetStatusPill v-else-if="recState === 'none'" text="Not available" tone="muted" data-testid="recording-none" />
          <UploadRecording :event="event" compact :hint="false" button-testid="recording-open" :auto-open="autoUpload" />
          <button v-if="att" type="button" class="text-ink-gray-7 underline hover:text-ink-gray-9" data-testid="recording-details" @click="showRec(false)">Details</button>
        </template>
        <template v-else>
          <MeetStatusPill v-if="need === 'missing'" :text="RECORDING_MISSING" tone="failed" data-testid="recording-missing" />
          <span class="text-ink-gray-6" data-testid="recording-auto">{{ recNote || 'No recording yet.' }}</span>
          <button v-if="att" type="button" class="text-ink-gray-7 underline hover:text-ink-gray-9" data-testid="recording-open" @click="showRec(false)">Details</button>
        </template>
        <span v-if="internal && att" class="text-ink-gray-6" data-testid="internal-joined">· {{ joinedCount }}</span>
      </div>
      <!-- who was on the meeting and how long each attended; Done unless the client didn't join (31 Dec 2026) -->
      <template v-if="ended && participants.length">
        <label class="self-start pt-0.5 text-ink-gray-6">Participants</label>
        <div class="min-w-0 space-y-1 text-sm" data-testid="meeting-participants">
          <div v-for="p in participants" :key="p.key" class="flex min-w-0 flex-wrap items-baseline gap-x-2" :data-testid="p.key === 'client' ? 'participant-client' : 'participant'">
            <span class="text-ink-gray-8">{{ p.name }}</span><span v-if="p.role" class="text-xs text-ink-gray-5">{{ p.role }}</span>
            <span v-if="p.text" class="tabular-nums" :class="p.off ? 'text-ink-amber-8' : 'text-ink-gray-6'">· {{ p.text }}</span>
            <span v-if="p.badge" class="rounded-4 px-1.5 text-xs" :class="TONE[p.badge.tone]" :title="p.badge.title || ''" data-testid="participant-badge">{{ p.badge.text }}</span>
            <span v-if="p.email" class="text-xs text-ink-gray-6" data-testid="guest-email">{{ p.email }}</span>
            <span v-if="p.hint" class="rounded-4 bg-surface-blue-1 px-1.5 text-xs text-ink-blue-7" data-testid="guest-hint">{{ p.hint }}</span>
            <button v-if="p.sessions?.length > 1" type="button" class="text-xs text-ink-gray-6 underline hover:text-ink-gray-8" data-testid="participant-sessions" @click="toggleSessions(p.key)">{{ p.sessions.length }} sessions</button>
            <!-- not confirmed yet: the RM picks the guest who is the client; it is remembered for this BA (an email of theirs is added) -->
            <Button v-if="p.guest && att?.client?.joined === null && canWork" size="sm" :variant="p.guest.key === att.client.guestKey ? 'solid' : 'subtle'" :label="p.guest.email ? 'Confirm and save email' : 'Tag as the client'" data-testid="one-client-yes" @click="clientYes(true, p.guest.key)" />
            <span v-if="openSessions.has(p.key)" class="w-full pl-2 text-xs tabular-nums text-ink-gray-6" data-testid="participant-session-list">{{ p.sessions.map((x) => `${hhmm(x.join)} – ${hhmm(x.leave)}`).join(' · ') }}</span>
            <span v-if="p.sync" class="w-full text-xs text-ink-gray-5" data-testid="contact-sync">Google Contacts: {{ p.sync.status === 'synced' ? `Synced · ${p.sync.resourceName}` : 'Not synced' }}</span>
          </div>
          <div v-if="att?.client?.joined === null && canWork" class="pt-1" data-testid="one-client-confirm"><Button size="sm" :label="guests.length > 1 ? 'None of them is the client' : 'Not the client'" data-testid="one-client-no" @click="clientYes(false)" /></div>
          <!-- confirmed from a guest, or "none of them": can be undone -->
          <div v-else-if="att?.client && att.client.match !== 'email' && att.client.joined !== null && guestsOf(att).length && canWork" class="pt-1">
            <button type="button" class="text-ink-gray-7 underline hover:text-ink-gray-9" data-testid="one-client-change" @click="clientYes(null)">{{ att.client.joined ? 'Not the client? Change' : 'Undo' }}</button>
          </div>
          <div v-else-if="canMark && canWork" class="pt-1">
            <Button v-if="manual !== false" size="sm" label="Client didn't join" data-testid="client-joined-no" @click="answer(false)" />
            <button v-else type="button" class="text-ink-gray-7 underline hover:text-ink-gray-9" data-testid="client-joined-undo" @click="answer(true)">Undo: the client joined</button>
          </div>
        </div>
      </template>
    </template>
  </template>
</template>
