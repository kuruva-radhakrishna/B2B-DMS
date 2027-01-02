<script setup>
// "Create an Event" (Fig 7978/25046; D05 §4.4; EVT-001/002). Used from: record Events tab, after a Followup /
// Interested call (Internal Meeting not offered), and Calendar "Create" (Linked With picker, Fig 21784).
import { stageLabel } from '@/utils/labels'
import { roleLabel } from '@/utils/labels'
import EventNotifications from '@/components/EventNotifications.vue'
import AttendeePicker from '@/components/AttendeePicker.vue'
import { timeOptions, TIME_FORMAT, todayIso, nextMinute, pastReason } from '@/utils/timeOptions'
import { ref, computed, watch, nextTick } from 'vue'
import { Dialog, Button, FormControl, Switch, MultiSelect, Combobox, toast } from 'frappe-ui'
import { useDb } from '@/stores/db'
import { EVENT_TYPES, EVENT_COLOR } from '@/data/masters'
import { createEvent, updateEvent } from '@/services/work'
import { loadOtherBusy, overlapsBusy, publishBusy, OVERLAP_WARNING } from '@/services/busy'
import { clientName, fullName } from '@/services/lifecycle'
import { visibleUserIds } from '@/services/access'
import { toInputDate, toInputTime, combineDateTime } from '@/utils/format'
// meetings: the Video Conference choice (1-1 now / later), 1-1 meetings, cancelling
import { VC_KINDS, VIDEO_TYPES, isVideoType, isOneToOne, meetWhen, vcKindsFor } from '@mh/core-ui/meet/rules.js'
import { refreshMeets, createOneToOneEvent, updateOneToOne, cancelMeetingEvent, canCancelMeeting, canCreateMeetingLink, defaultOneToOneAttendees, emailOf, meetingPeople } from '@/services/meetings'
import { useRouter } from 'vue-router'
// docs/MEETINGS_V3_REPORT.md: compact meeting rows (link, attendance, recording) above Description, only for meetings
import MeetingRows from '@/components/meetings/MeetingRows.vue'
import RecordingPanel from '@/components/meetings/RecordingPanel.vue'
import AvailabilityDay from '@/components/meetings/AvailabilityDay.vue'
// docs/MEETINGS_V3_REPORT.md: a client group's Bulk Meet event (interest); since 10 Dec 2026 made by a tick on any event, not a type
import BulkMeetEvent from '@/components/meetings/BulkMeetEvent.vue'
import { openMeetsFor, bulkMeetEventOf, addToBulkMeet, interestBlock } from '@/services/meetings'
// docs/MEETINGS_V3_REPORT.md: who can be added, Ask TL, the availability check, the Meeting ready sheet and the composer
import OneLinkForm from '@/components/meetings/OneLinkForm.vue'
import { onboardingRunners, allowedAttendeeIds, canAskTlForAdmin, askTlForAdmin, availabilityFor, clashText } from '@/services/meetings'
// product owner, 9–10 Dec 2026: internal meetings on Google Meet; after a meeting only its title and description change
import { createInternalMeeting, updateInternalMeeting, internalAttendeeIds, meetingOver, saveMeetingWrapUp } from '@/services/meetings'
import { clock12 } from '@mh/core-ui/meet/bulk.js'
import { groupSessions } from '@mh/core-ui/meet/recurrence.js' // recurring 1-Many meets: product owner 28 Dec 2026
import DataSelect from '@mh/core-ui/components/DataSelect.vue'

const props = defineProps({
  clientId: String, // fixed client (record tab / after call)
  afterCall: Boolean, // opened by call log -> no Internal Meeting, type preset Call Follow-up
  event: Object, // edit mode
  title: { type: String, default: 'Create an Event' },
  submitLabel: { type: String, default: 'Create' },
  dismissible: { type: Boolean, default: true },
  autoUpload: Boolean, // opened from "Upload" on the missing-recording notification
  viewOnly: Boolean, // someone who can't change it still sees it (21 Dec 2026: a click must never do nothing)
  showRecordLink: Boolean, // opened from the Events list: "Open client record" in a new browser tab (28 Dec 2026)
})
// Recording & files beside the form, in the same window ({ autoplay } while open; product owner, 30 Dec 2026)
const rec = ref(null)
const bulkRef = ref(null); const bulkDirty = ref(0) // Bulk Meet: unsaved reasons (Save replaces Close)
const open = defineModel('open', { default: false })
const emit = defineEmits(['created', 'cancel'])
const db = useDb()

// Notifications (Frappe CRM rows: type · before · interval). Old events kept minutes in "reminders".
const MIN = { minutes: 1, hours: 60, days: 1440, weeks: 10080 }
const toMinutes = (n) => (Number(n.before) || 0) * (MIN[n.interval] || 1)
const fromMinutes = (m) => (m % 10080 === 0 ? { type: 'Notification', before: m / 10080, interval: 'weeks' } : m % 1440 === 0 ? { type: 'Notification', before: m / 1440, interval: 'days' } : m % 60 === 0 && m >= 60 ? { type: 'Notification', before: m / 60, interval: 'hours' } : { type: 'Notification', before: m, interval: 'minutes' })
const defaultNotifications = () => (db.settings?.eventReminders?.length ? db.settings.eventReminders : [10]).map(fromMinutes)
const notificationsOf = (e) => (Array.isArray(e.notifications) ? e.notifications.map((n) => ({ ...n })) : (e.reminders || []).map(fromMinutes)) // all rows removed = no reminder
const blank = () => {
  const s = nextMinute() // never in the past
  const e = new Date(s.getTime() + 2 * 60000) // default length 2 minutes (product owner, 13 Nov 2026)
  return { type: 'Call Follow-up', title: '', allDay: false, date: toInputDate(s), startT: toInputTime(s), endT: toInputTime(e), clientId: props.clientId || '', clientNames: [], attendees: [db.sessionUserId], description: '', notifications: defaultNotifications(),
    vc: '', memberKey: '', extraKeys: [], duration: 30, sendInvite: false, sendUpdates: 'none', saveContacts: true, online: true }
}
const f = ref(blank())
const busyClash = computed(() => {
  const st = combineDateTime(f.value.date, f.value.allDay ? '00:00' : f.value.startT); const en = combineDateTime(f.value.date, f.value.allDay ? '23:59' : f.value.endT)
  return !!(st && en && overlapsBusy(st, en))
})
const error = ref('')
watch(open, (v) => {
  if (!v) return
  error.value = ''
  loadOtherBusy(db.sessionUserId) // F4: the other website's busy times of the signed-in user
  rec.value = null
  stage.value = 'form'; made.value = null; cancelling.value = false; cancelReason.value = ''; retryable.value = false; askAdmin.value = false; clashOk.value = false
  refreshMeets() // the company's bulk meets, for the "Interested in …" ticks
  if (props.event) {
    const e = props.event
    const m = e.meeting || {}
    f.value = { type: e.type, title: e.title, allDay: e.allDay, date: toInputDate(e.start), startT: toInputTime(e.start), endT: toInputTime(e.end), clientId: e.clientId || '', clientNames: [...(e.clientNames || [])], attendees: [...e.attendees], description: e.description || '', notifications: notificationsOf(e),
      vc: ['one_now', 'one_later'].includes(m.kind) || (m.kind === 'in_person' && isVideoType(e.type)) ? m.kind : '',
      memberKey: m.clientMemberKey || '', extraKeys: (m.memberKeys || []).filter((k) => k !== m.clientMemberKey), duration: m.duration || Math.max(5, Math.round((e.end - e.start) / 60000)), sendInvite: !!m.sendClientInvite, sendUpdates: m.sendUpdates || (m.sendClientInvite ? 'externalOnly' : 'none'), saveContacts: (m.contactSync || [])[0]?.status !== 'not_synced', online: m.kind === 'internal' }

  } else f.value = blank()
})
// Bulk Meet is offered only while a meet is open for this client and this user (§5.2); an existing one keeps its type
const isBulkEvent = computed(() => props.event?.type === 'Bulk Meet')
// Bulk meet interest (product owner, 10 Dec 2026): not an event type any more. Any client event offers "Interested in
// a family already in a meet is not offered it again
const interestOf = (m) => bulkMeetEventOf(m.meetId, client.value?.id)
// "Bulk Meet" as a type again (product owner, 21 Dec 2026): the client is only interested in the monthly meet, so the IS
// adds the family to it and nothing else. Offered while a meet is open for this client; Save adds the family and opens
// their Bulk Meet event to register the people joining. It is the only way into a meet (no tick on other events).
const bulkChoices = computed(() => (props.event || !client.value || interestBlock(client.value) ? [] : openMeetsFor(client.value).filter((m) => !interestOf(m))))
// one row per recurring meet, showing the date chosen for it (the next upcoming one first). Once for all sessions: a
// family already in one of its dates is not offered it again. (product owner 28 Dec 2026)
const seriesDate = ref({})
const bulkGroups = computed(() => groupSessions(bulkChoices.value)
  .filter((g) => !(g.meets[0].registration === 'all' && openMeetsFor(client.value).some((m) => m.seriesId === g.meets[0].seriesId && interestOf(m))))
  .map((g) => ({ ...g, meet: g.meets.find((m) => m.meetId === seriesDate.value[g.key]) || g.meets[0] })))
function pickDate(g, id) { seriesDate.value = { ...seriesDate.value, [g.key]: id }; bulkPick.value = id }
const newBulk = computed(() => !props.event && f.value.type === 'Bulk Meet')
const bulkPick = ref('')
async function submitBulk() {
  const m = bulkChoices.value.find((x) => x.meetId === bulkPick.value); if (!m) { error.value = 'Choose the bulk meet.'; return }
  saving.value = true
  const r = await addToBulkMeet({ clientId: f.value.clientId, meetId: m.meetId })
  saving.value = false
  if (!r.ok) { error.value = r.message; return }
  toast.success(`Added to '${m.topic}'. Now register the people who are joining.`)
  open.value = false; emit('created', r.event)
  router.push({ path: `/record/${f.value.clientId}`, query: { tab: 'events', focus: r.event.id, event: r.event.id } }) // next step: register
}
// product owner 28 Dec 2026: 1-1 Intro is not offered here; an older event of that type still shows it
const typeOptions = computed(() => [...EVENT_TYPES, ...(props.event?.type === '1-1 Intro' ? [{ value: '1-1 Intro' }] : [])].filter((t) => !(props.afterCall && t.value === 'Internal Meeting'))
  .filter((t) => t.value !== 'Bulk Meet' || isBulkEvent.value || bulkChoices.value.length)
  .filter((t) => !isOneToOne(props.event?.meeting?.kind) || VIDEO_TYPES.includes(t.value))
  // a saved follow-up is never turned into a meeting: a meeting is made new, with its link, people and recording (2 Jan 2027)
  .filter((t) => !props.event || meetingEvent.value || !(isVideoType(t.value) || ['In-Person Meeting', 'Internal Meeting', 'Bulk Meet'].includes(t.value)) || t.value === props.event.type)
  .map((t) => ({ label: t.value, value: t.value })))
const client = computed(() => db.clientById(f.value.clientId))
watch(() => [newBulk.value, bulkChoices.value], ([on, l]) => { if (on && !l.some((m) => m.meetId === bulkPick.value)) bulkPick.value = l[0]?.meetId || '' }) // not immediate: client is declared below
const groupPeople = computed(() => (client.value ? client.value.members.filter((m) => !m.investor).map((m) => fullName(m)) : [])) // investors are not in event Client Name
watch(client, (c) => { if (c && !f.value.clientNames.length) f.value.clientNames = [clientName(c)] }, { immediate: true })
const linkable = computed(() => {
  const ids = visibleUserIds()
  return db.clients.filter((c) => ['Prospect', 'Lead'].includes(c.stage) && c.members.some((m) => !m.investor) && (db.me.role === 'Admin' || ids.includes(c.assignedTo))).map((c) => ({ label: `${clientName(c)} · ${stageLabel(c.stage)}`, value: c.id }))
})
// Attendees: creator + direct senior + own team (D03 §5). Colleagues under the same senior count as "team" only for an
// Investment Specialist (same TL). Team Leaders (and VPs) are independent of each other: another TL under the same VP,
// and that TL's team, are not offered (product owner, 13 Nov 2026).
const attendeeOptions = computed(() => {
  const me = db.me
  const runners = new Set(onboardingRunners(f.value.type, f.value.clientId).allowed) // 1-1 Intro / Portal Training: the seniors who run them (30 Dec 2026)
  const oneOk = isOne.value || isInternal.value ? new Set([me.id, ...(isInternal.value ? internalAttendeeIds() : allowedAttendeeIds()), ...(props.event?.attendees || []), ...runners]) : null // V3 §6.1 for a 1-1 and an internal meeting (people already in it stay)
  return db.users.filter((u) => u.active && (oneOk ? oneOk.has(u.id) : (u.id === me.id || u.id === me.reportsTo || u.reportsTo === me.id || runners.has(u.id) || (me.role === 'IS' && me.reportsTo && u.reportsTo === me.reportsTo)))).map((u) => ({ label: `${u.name} (${roleLabel(u.role)})`, name: u.name, sub: `${u.mhf_id} · ${roleLabel(u.role)}`, value: u.id }))
})
// End time: picking a start always sets the end to start + 2 minutes (the default length); the end can then be
// changed, its list offering only times after the start (product owner, 13 Nov 2026).
const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0) }
const toHHMM = (n) => { n = Math.max(0, Math.min(23 * 60 + 59, n)); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` }
watch(() => [f.value, f.value.startT], ([form, now], [formBefore]) => {
  if (form !== formBefore || !now) return // a new or opened event fills the whole form: keep its own end time
  form.endT = toHHMM(toMin(now) + 2)
})
// ---------------------------------------------------------------- meetings
const router = useRouter()
function openRecord() { window.open(router.resolve({ path: `/record/${props.event.clientId}`, query: { tab: 'events' } }).href, '_blank', 'noopener') }
const isVC = computed(() => isVideoType(f.value.type)) // Video Conference, 1-1 Intro, Portal Training

const isOne = computed(() => isVC.value && isOneToOne(f.value.vc))
// Internal meeting: on Google Meet by default (a link is made, recorded by itself), or in person (product owner, 9 Dec 2026)
const isInternal = computed(() => f.value.type === 'Internal Meeting')
const internalOnline = computed(() => isInternal.value && (props.event ? props.event.meeting?.kind === 'internal' : f.value.online && canLink.value))
const timed = computed(() => isOne.value || internalOnline.value) // start + length instead of start and end
watch(() => f.value.type, (t) => {
  if (t !== 'Internal Meeting' || props.event) return
  f.value.online = canLink.value; f.value.duration = 30; f.value.allDay = false
  const q = 15 * 60000; const s = new Date(Math.ceil((Date.now() + 5 * 60000) / q) * q); f.value.date = toInputDate(s); f.value.startT = toInputTime(s)
})
// After the meeting the event keeps the same form (product owner, 10 Dec 2026). What happened stays as it is (type, time,
// people, the client); the title and Description change, and the Recording button opens the recording. No outcome, as
// for every other event.
const over = computed(() => meetingOver(props.event))
function saveWrapUp() {
  const e = props.event
  if (!f.value.title.trim() && e.title) { error.value = 'Title is required.'; return }
  const r = saveMeetingWrapUp(e, { description: f.value.description })
  if (!r.ok) { error.value = r.message; return }
  const titled = !!f.value.title.trim() && f.value.title.trim() !== e.title
  if (titled) updateEvent(e, { title: f.value.title.trim() })
  if (r.descriptionSaved || titled) toast.success('Event updated')
  open.value = false
}
const NOT_SAVED = 'The meeting could not be saved. Please try again.' // never close or stay silent on a failure (31 Dec 2026)
async function submitInternal() {
  if (!f.value.title.trim()) { error.value = 'Title is required.'; return }
  if (avail.value.busy.length && !clashOk.value) { stage.value = 'clash'; return }
  saving.value = true; retryable.value = false
  try {
    const start = combineDateTime(f.value.date, f.value.startT)
    const body = { title: f.value.title, start, duration: Number(f.value.duration), attendees: f.value.attendees, description: f.value.description, notifications: f.value.notifications.map((n) => ({ ...n })) }
    if (props.event) {
      const r = await updateInternalMeeting(props.event, body)
      if (!r.ok) { error.value = r.message; retryable.value = r.code === 'PROVIDER_DOWN'; return }
      toast.success('Meeting updated'); open.value = false; return
    }
    const r = await createInternalMeeting({ ...body, clashes: clashOk.value ? avail.value.busy.map((b) => b.userId) : [] })
    if (!r.ok) { error.value = r.message; retryable.value = r.code === 'PROVIDER_DOWN'; return }
    made.value = r.event; stage.value = 'result'
  } catch (err) { console.error(err); error.value = NOT_SAVED } finally { saving.value = false }
}
const meetingEvent = computed(() => !!props.event && (!!props.event.meeting || isVideoType(props.event.type) || props.event.type === 'In-Person Meeting'))
// a booked 1-1 can still move between the video types until it is held (as its tag could before); other meetings keep their type
const lockedType = computed(() => !!props.event?.meeting?.kind && props.event.meeting.kind !== 'in_person' && !isOneToOne(props.event.meeting.kind))
const canLink = computed(() => canCreateMeetingLink())

const persons = computed(() => (client.value ? client.value.members.filter((m) => !m.investor) : []))
const memberOptions = computed(() => persons.value.map((m) => ({ label: `${fullName(m)}${m.relationship ? ` (${m.relationship})` : ''}`, value: m.key })))
const memberEmail = computed(() => emailOf(persons.value.find((m) => m.key === f.value.memberKey)))
// 1-1: other people of the group joining too (product owner, 9 Dec 2026); the client above gets the calendar invite

watch(() => f.value.memberKey, (k) => { if (Array.isArray(f.value.extraKeys)) f.value.extraKeys = f.value.extraKeys.filter((x) => x !== k) })
// Client: one multi-select (10 Dec 2026). The first person picked is the client of the meeting (calendar invite, link
// message); the others join too (memberKeys)
const clientKeys = computed({
  get: () => (f.value.memberKey ? [f.value.memberKey, ...(f.value.extraKeys || []).filter((k) => k !== f.value.memberKey)] : []),
  set: (v) => { const list = [...new Set(v || [])]; f.value.memberKey = list[0] || ''; f.value.extraKeys = list.slice(1) },
})
const inviteName = computed(() => { const m = persons.value.find((x) => x.key === f.value.memberKey); return m ? m.first_name || fullName(m) : 'the client' })
const DURATIONS = [15, 30, 45, 60, 90, 120].map((n) => ({ label: n < 60 ? `${n} minutes` : n === 60 ? '1 hour' : `${n / 60} hours`, value: n }))
watch(() => f.value.vc, (v, old) => {
  if (!v || v === old || props.event) return

  if (isOneToOne(v)) {
    f.value.attendees = [...new Set([db.sessionUserId, ...defaultOneToOneAttendees()])] // the IS's Team Leader is pre-selected (§5.2)
    if (!f.value.memberKey) f.value.memberKey = persons.value[0]?.key || ''
    f.value.duration = 30
    if (v === 'one_later') { const q = 15 * 60000; const t = new Date(Math.ceil((Date.now() + 5 * 60000) / q) * q); f.value.date = toInputDate(t); f.value.startT = toInputTime(t) } // a 1-1 later starts on the next quarter hour, never a minute away
  }
})
watch(() => f.value.type, (t) => { if (!props.event && (!isVideoType(t) || !vcKinds.value.some((k) => k.value === f.value.vc))) f.value.vc = '' })
// 1-1 Intro / Portal Training: how it happens - online (Google Meet) or in person (product owner, 30 Dec 2026)
const vcKinds = computed(() => vcKindsFor(f.value.type))
const inPersonVC = computed(() => isVC.value && f.value.vc === 'in_person')
watch(() => f.value.vc, (v) => { if (v === 'in_person' && !props.event) { f.value.allDay = false; f.value.duration = 45; f.value.endT = toHHMM(toMin(f.value.startT) + 45) } })
// who runs it, pre-selected without a word (product owner, 30 Dec 2026): a 1-1 Intro by someone one or two levels above the
// BA's RM; a Portal Training by a TL or above in the RM's line, or L&D. Anyone already picked from that group is kept.
watch(() => [f.value.type, f.value.vc, f.value.clientId], () => {
  if (props.event || !f.value.vc) return
  const r = onboardingRunners(f.value.type, f.value.clientId); if (!r.preset.length) return
  if (f.value.attendees.some((id) => r.allowed.includes(id))) return // already run by someone allowed (the creator too, e.g. L&D)
  f.value.attendees = [...new Set([db.sessionUserId, ...f.value.attendees.filter((id) => id === db.sessionUserId), ...r.preset])]
}, { flush: 'post' })
// 31 Dec 2026: Google's own invite emails are off by default (the DMS sends its branded WhatsApp + email); the choice sets sendInvite
watch(() => f.value.sendUpdates, (v) => { f.value.sendInvite = v !== 'none' && !!memberEmail.value })
const SEND_UPDATES = [{ value: 'none', label: 'None: the DMS sends its own WhatsApp and email' }, { value: 'externalOnly', label: 'Only people outside Money Honey' }, { value: 'all', label: 'Everyone, colleagues too' }]
watch(client, () => { if (!props.event && !persons.value.some((m) => m.key === f.value.memberKey)) f.value.memberKey = persons.value[0]?.key || '' })
// ---------------------------------------------------------------- Bulk Meet (§5.2)

const stage = ref('form'); const made = ref(null); const saving = ref(false); const retryable = ref(false)
// ---------------------------------------------------------------- 1-1: Ask TL, availability, clash confirm (§6.1–6.2)
const askAdmin = ref(false); const clashOk = ref(false)
const hasAdmin = computed(() => f.value.attendees.some((id) => db.userById(id)?.role === 'Admin'))
const showAsk = computed(() => isOne.value && canAskTlForAdmin() && !hasAdmin.value)
const asked = computed(() => props.event?.meeting?.adminRequest?.state === 'asked')
function askTl() {
  if (!props.event) { askAdmin.value = !askAdmin.value; return }
  const r = askTlForAdmin(props.event); if (!r.ok) { toast.error(r.message); return }
  toast.success('Your Team Leader has been asked to add Admin')
}
const avail = ref({ busy: [], next: null, loading: false, key: '' })
const availKey = computed(() => {
  if (!timed.value || over.value || stage.value === 'result' || stage.value === 'compose') return '' // the clash confirm keeps the check (and its busy list)
  const st = f.value.vc === 'one_now' && !props.event ? 'now' : combineDateTime(f.value.date, f.value.startT)
  return JSON.stringify([st, Number(f.value.duration), [...f.value.attendees].sort()])
})
let availTimer = null
watch(availKey, (k) => {
  clashOk.value = false
  clearTimeout(availTimer); if (!k) { avail.value = { busy: [], next: null, loading: false, key: '' }; return }
  avail.value = { ...avail.value, loading: true }
  availTimer = setTimeout(async () => {
    const [st, dur, ids] = JSON.parse(k)
    const r = await availabilityFor({ attendees: ids, start: st === 'now' ? Date.now() : st, duration: dur, excludeEventId: props.event?.id || null })
    if (availKey.value === k) avail.value = { ...r, loading: false, key: k }
  }, 350)
}, { immediate: true })

/** A free time picked from the suggestions or the day view: the meeting moves there (a "now" meeting becomes "later"). */
function useSlot(t) {
  if (!t) return
  if (f.value.vc === 'one_now' && !props.event) f.value.vc = 'one_later'
  f.value.date = toInputDate(t); f.value.startT = toInputTime(t)
}
const slotLabel = (t) => (new Date(t).toDateString() === new Date().toDateString() ? clock12(t) : `${toInputDate(t) === toInputDate(Date.now() + 86400000) ? 'Tomorrow' : new Date(t).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} ${clock12(t)}`)
const showDay = ref(false)
const availStart = computed(() => (f.value.vc === 'one_now' && !props.event ? Date.now() : combineDateTime(f.value.date, f.value.startT)))
const clashLine = computed(() => avail.value.busy.length === 1 ? `${avail.value.busy[0].name} is busy at this time. Schedule anyway?` : `${avail.value.busy.map((b) => b.name).join(', ')} are busy at this time. Schedule anyway?`)
const cancelling = ref(false); const cancelReason = ref('')
// the reason box is at the bottom: bring it into view and put the cursor in it
watch(cancelling, (v) => { if (v) nextTick(() => document.querySelector('[data-testid="meeting-cancel-reason"] textarea, textarea[data-testid="meeting-cancel-reason"]')?.focus()) })

async function copyLink(url) { try { await navigator.clipboard.writeText(url) } catch { /* plain http on a LAN address */ } toast.success('Link copied') }
// Send link (21 Dec 2026): WhatsApp, email or both, to the number and email picked from the person's own (OneLinkForm)
function sendToClient() { if (made.value) stage.value = 'compose' }
function done() { open.value = false; emit('created', made.value) }
// ---------------------------------------------------------------- the Meeting ready sheet (§6.3)
const readyWhen = computed(() => {
  const e = made.value; if (!e) return ''
  const d = new Date(e.start).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
  return `${d}, ${clock12(e.start).replace(/ (am|pm)$/, (x) => (clock12(e.end).endsWith(x.trim()) ? '' : x))}–${clock12(e.end)} IST`
})
// "Send link to Ishaan", "Send link to Ishaan & Omkar", "Send link to 3 people": everyone in the meeting gets it
const readySendLabel = computed(() => {
  const ks = made.value ? meetingPeople(made.value) : []; const names = ks.map((k) => client.value?.members.find((m) => m.key === k)).filter(Boolean).map((m) => m.first_name || fullName(m))
  return names.length > 2 ? `Send link to ${names.length} people` : `Send link to ${names.join(' & ')}`
})
const readyPerson = computed(() => (made.value ? client.value?.members.find((m) => m.key === made.value.meeting?.clientMemberKey) || null : null))
const readyLine = computed(() => {
  const e = made.value; if (!e) return ''
  const people = (e.attendees || []).map((id) => db.userById(id)).filter(Boolean).map((u) => (u.role === 'IS' || u.id === e.createdBy ? u.name : `${u.name} (${roleLabel(u.role)})`))
  if (e.meeting?.kind === 'internal') return people.join(' · ')
  return [`${readyPerson.value ? fullName(readyPerson.value) : (e.clientNames || [])[0]} (client)`, ...people].join(' · ')
})
const readyClash = computed(() => (made.value?.meeting?.clashes || []).map((c) => db.userById(c.userId)?.name?.split(' ')[0]).filter(Boolean))
function joinNow() { window.open(made.value.meeting.meetLink, '_blank', 'noopener') }
async function submitMeeting() {
  if (!f.value.clientId) { error.value = 'Link the event to a client.'; return }
  if (isOne.value && !f.value.memberKey) { error.value = 'Choose who from the record joins.'; return }
  if (isOne.value && avail.value.busy.length && !clashOk.value) { stage.value = 'clash'; return } // §6.2: a small confirm
  saving.value = true; retryable.value = false
  try {
    const startOf = () => combineDateTime(f.value.date, f.value.startT)
    if (props.event) {
      const e = props.event
      const r = await updateOneToOne(e, { type: f.value.type, start: startOf(), duration: Number(f.value.duration), attendees: f.value.attendees, memberKey: f.value.memberKey, memberKeys: [f.value.memberKey, ...(f.value.extraKeys || [])], sendClientInvite: f.value.sendInvite, sendUpdates: f.value.sendUpdates, saveContacts: f.value.saveContacts, title: f.value.title.trim() || e.title, description: f.value.description, notifications: f.value.notifications.map((n) => ({ ...n })) })
      if (!r.ok) { error.value = r.message; retryable.value = r.code === 'PROVIDER_DOWN'; return }

      toast.success('Meeting updated'); open.value = false; return
    }
    const r = await createOneToOneEvent({ clientId: f.value.clientId, type: f.value.type, kind: f.value.vc, start: f.value.vc === 'one_now' ? null : startOf(), duration: Number(f.value.duration), memberKey: f.value.memberKey, memberKeys: f.value.extraKeys || [],
        attendees: f.value.attendees, sendClientInvite: f.value.sendInvite, sendUpdates: f.value.sendUpdates, saveContacts: f.value.saveContacts, title: f.value.title, description: f.value.description, notifications: f.value.notifications.map((n) => ({ ...n })),
        askAdmin: askAdmin.value, clashes: clashOk.value ? avail.value.busy.map((b) => b.userId) : [] })
    if (!r.ok) { error.value = r.message; retryable.value = r.code === 'PROVIDER_DOWN'; return }
    made.value = r.event; stage.value = 'result'
  } catch (err) { console.error(err); error.value = NOT_SAVED } finally { saving.value = false }
}
async function confirmCancel() {
  saving.value = true
  const r = await cancelMeetingEvent(props.event, cancelReason.value)
  saving.value = false
  if (!r.ok) { error.value = r.message; return }
  toast.success('Meeting cancelled'); open.value = false
}
const submitText = computed(() => (newBulk.value ? 'Add to bulk meet' : retryable.value ? 'Try again' : props.event ? props.submitLabel : f.value.vc === 'one_now' ? 'Create and start' : props.submitLabel))
const dot = { blue: 'bg-surface-blue-7', violet: 'bg-surface-violet-7', green: 'bg-surface-green-7', orange: 'bg-surface-orange-7', gray: 'bg-surface-gray-7', teal: 'bg-surface-teal-7', pink: 'bg-surface-pink-7', cyan: 'bg-surface-cyan-7' }

function submit() {
  error.value = ''
  if (props.viewOnly) return
  if (newBulk.value) return submitBulk()
  if (over.value) return saveWrapUp()
  if (internalOnline.value) return submitInternal()
  if (isVC.value && !props.event && !f.value.vc) { error.value = vcKinds.value.length > 2 ? 'Choose how: online now, online later or in person.' : 'Choose how: 1-1 meeting now or 1-1 meeting later.'; return }
  if (isOne.value) return submitMeeting()
  try {
    const start = combineDateTime(f.value.date, f.value.allDay ? '00:00' : f.value.startT)
    const end = combineDateTime(f.value.date, f.value.allDay ? '23:59' : f.value.endT)
    // nothing in the past: a new event, or an opened one whose date or time was changed
    if (!props.event || start !== props.event.start) { const why = f.value.allDay ? (f.value.date < todayIso() ? 'Date must be today or later.' : '') : pastReason(start); if (why) { error.value = why; return } }
    const payload = { ...((f.value.type === 'In-Person Meeting' || inPersonVC.value) && !props.event ? { meeting: { kind: 'in_person' } } : {}), type: f.value.type, title: f.value.title, allDay: f.value.allDay, start, end, clientId: f.value.clientId || null, clientNames: f.value.clientNames, attendees: f.value.attendees.length ? f.value.attendees : [db.sessionUserId], description: f.value.description, notifications: f.value.notifications.map((n) => ({ ...n })), reminders: f.value.notifications.filter((n) => n.type === 'Notification').map(toMinutes) }
    if (props.event) { updateEvent(props.event, payload); publishBusy(); toast.success('Event updated'); open.value = false; return }
    const wasPool = client.value?.stage === 'Pool'
    const e = createEvent(payload)
    publishBusy()
    if (wasPool) toast.success('Event created. The record is now your Prospect.')
    else toast.success('Event created')
    open.value = false
    emit('created', e)
  } catch (e) { error.value = e.message }
}
function cancel() { open.value = false; emit('cancel') }
</script>
<template>
  <Dialog v-model:open="open" :title="stage === 'result' ? 'Meeting ready' : stage === 'compose' ? 'Send the meeting link' : isBulkEvent ? 'Bulk meet' : title" :size="isBulkEvent ? '3xl' : rec ? '6xl' : meetingEvent ? '2xl' : 'xl'" :dismissible="dismissible">
    <div v-if="stage === 'result' && made" class="space-y-3 text-base" data-testid="meeting-result">
      <div data-testid="meeting-ready">
        <div class="text-ink-gray-8" data-testid="ready-when">{{ readyWhen }}</div>
        <div class="mt-0.5 text-sm text-ink-gray-7" data-testid="ready-line">With {{ readyLine }}<span v-if="readyClash.length" class="text-ink-amber-8"> · {{ readyClash.join(', ') }} {{ readyClash.length === 1 ? 'has' : 'have' }} a clash</span></div>
      </div>
      <div class="group flex items-center gap-2 rounded-6 bg-surface-gray-1 px-3 py-2" data-testid="ready-link">
        <span class="min-w-0 flex-1 truncate text-ink-gray-8">{{ made.meeting.meetLink }}</span>
        <Button size="sm" variant="ghost" icon="lucide-copy" aria-label="Copy link" title="Copy link" data-testid="ready-copy" @click="copyLink(made.meeting.meetLink)" />
      </div>
    </div>
    <OneLinkForm v-else-if="stage === 'compose' && made && readyPerson" :client="client" :event-id="made.id" @sent="done" @cancel="stage = 'result'" />
    <div v-else-if="stage === 'clash'" class="space-y-3 text-base" data-testid="clash-confirm">
      <p class="text-ink-gray-8">{{ clashLine }}</p>
      <ul class="space-y-0.5 text-sm text-ink-gray-7"><li v-for="b in avail.busy" :key="b.userId">{{ clashText(b) }}</li></ul>
      <div class="flex flex-wrap justify-end gap-2"><Button label="Change time" data-testid="clash-change" @click="stage = 'form'" /><Button variant="solid" label="Schedule anyway" data-testid="clash-anyway" @click="clashOk = true; stage = 'form'; submit()" /></div>
    </div>
    <div v-else-if="isBulkEvent" class="space-y-4">
      <BulkMeetEvent ref="bulkRef" :event="event" @navigate="open = false" @removed="open = false" @dirty="bulkDirty = $event" />
      <!-- no Note here (product owner, 9 Dec 2026) -->
    </div>
    <!-- a new Bulk Meet event: only which meet (21 Dec 2026) -->
    <div v-else-if="newBulk" class="space-y-4 text-base" data-testid="new-bulk">
      <div class="grid grid-cols-1 items-center gap-x-4 gap-y-1.5 sm:grid-cols-[110px_1fr]">
        <label class="text-ink-gray-6">Type</label>
        <div class="w-full sm:w-48"><FormControl v-model="f.type" type="select" :options="typeOptions" data-testid="event-type" /></div>
        <label class="self-start pt-2 text-ink-gray-6">Bulk meet <span class="text-ink-red-5">*</span></label>
        <div class="grid gap-1.5" role="radiogroup" aria-label="Bulk meet">
          <label v-for="g in bulkGroups" :key="g.key" class="flex cursor-pointer items-start gap-2.5 rounded-6 border px-3 py-2 hover:bg-surface-gray-1" :class="bulkPick === g.meet.meetId ? 'border-outline-gray-4 bg-surface-gray-1' : 'border-outline-gray-2'" :data-testid="`new-bulk-${g.meet.meetId}`">
            <input v-model="bulkPick" type="radio" name="new-bulk-meet" :value="g.meet.meetId" class="mt-1" />
            <span class="min-w-0 flex-1"><span class="block truncate text-ink-gray-9">{{ g.meet.topic }}</span><span class="block text-sm text-ink-gray-6">{{ meetWhen(g.meet.start) }}<template v-if="g.meet.seriesId"> · recurring{{ g.meet.registration === 'all' ? ', one registration covers all dates' : '' }}</template></span>
              <span v-if="g.meet.registration !== 'all' && g.meets.length > 1" class="mt-1 block w-64 max-w-full"><DataSelect :model-value="g.meet.meetId" compact :clearable="false" :options="g.meets.map((m) => ({ value: m.meetId, label: meetWhen(m.start) }))" aria-label="Date" data-testid="new-bulk-date" @update:model-value="pickDate(g, $event)" /></span>
            </span>
          </label>
        </div>
      </div>
      <p class="text-sm text-ink-gray-6">The record is added to the meet. Next you register the people who are joining, then send each their own link.</p>
      <p v-if="error" class="text-sm text-ink-red-7">{{ error }}</p>
    </div>
    <div v-else :class="rec && event ? 'grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : ''">
    <div class="space-y-4" :inert="viewOnly || null" :data-testid="over ? 'meeting-over' : null">
      <div class="grid grid-cols-1 items-center gap-x-4 gap-y-1.5 text-base sm:grid-cols-[110px_1fr] sm:gap-y-4">
        <label class="text-ink-gray-6">Title <span class="text-ink-red-5">*</span></label>
        <div class="flex flex-col gap-2 sm:flex-row">
          <div class="w-full shrink-0 sm:w-48">
            <FormControl v-model="f.type" type="select" :options="typeOptions" :disabled="lockedType || over" data-testid="event-type" />
          </div>
          <FormControl v-model="f.title" class="flex-1" :placeholder="isOne ? 'Meeting with the client – optional' : 'e.g. Portfolio review call'" />
        </div>
        <!-- §3: how the video conference happens (required) -->
        <template v-if="isVC && !event">
          <label class="self-start pt-2 text-ink-gray-6">How <span class="text-ink-red-5">*</span></label>
          <div class="grid gap-1.5" role="radiogroup" aria-label="How" data-testid="vc-choice">
            <label v-for="k in vcKinds" :key="k.value" class="flex items-start gap-2.5 rounded-6 border px-3 py-2"
              :class="[f.vc === k.value ? 'border-outline-gray-4 bg-surface-gray-1' : 'border-outline-gray-2', !canLink && k.value !== 'in_person' ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-surface-gray-1']" :data-testid="`vc-${k.value}`">
              <input v-model="f.vc" type="radio" name="vc-kind" :value="k.value" class="mt-1" :disabled="!canLink && k.value !== 'in_person'" />
              <span><span class="block text-base text-ink-gray-8">{{ k.label }}</span><span class="block text-sm text-ink-gray-6">{{ !canLink && k.value !== 'in_person' ? 'You do not have permission to create meeting links.' : k.help }}</span></span>
            </label>
          </div>
        </template>
        <template v-else-if="isVC && event && f.vc">
          <label class="text-ink-gray-6">How</label>
          <div class="text-base text-ink-gray-8">{{ vcKinds.find((k) => k.value === f.vc)?.label }}</div>
        </template>
        <template v-if="!isOne && !internalOnline && !inPersonVC">
        <label class="text-ink-gray-6">All Day</label>
        <Switch v-model="f.allDay" :inert="over || undefined" :class="over ? 'opacity-60' : ''" />
        </template>

        <template v-if="isOne">
          <label class="text-ink-gray-6">Client <span class="text-ink-red-5">*</span></label>
          <!-- one field for everyone from the family who joins (10 Dec 2026); the first one picked gets the calendar invite -->
          <div :inert="over || undefined" :class="over ? 'opacity-60' : ''"><MultiSelect v-model="clientKeys" :options="memberOptions" placeholder="Who from the record joins" data-testid="one-member" /></div>
          <template v-if="!over && f.memberKey">
          <span />
          <!-- 31 Dec 2026: Google Calendar invite emails (sendUpdates) and saving the invited email to the host's Google Contacts -->
          <div class="space-y-2 text-sm" data-testid="one-invite-options">
            <div><span class="mb-1 block text-xs text-ink-gray-6">Google Calendar invite emails</span>
              <DataSelect v-model="f.sendUpdates" :options="SEND_UPDATES" :clearable="false" :disabled="!memberEmail" data-testid="one-send-updates" /></div>
            <p class="text-xs text-ink-gray-6" data-testid="one-invite-hint">{{ !memberEmail ? `No email saved for ${inviteName}: they'll ask to join and you admit them.` : f.sendUpdates === 'none' ? "Google sends nothing. If the client isn't signed in with this email, they'll ask to join and you admit them." : `Google also emails the invite to ${f.sendUpdates === 'all' ? 'everyone on the meeting' : inviteName}.` }}</p>
            <label class="flex items-start gap-2" :class="memberEmail ? 'text-ink-gray-8' : 'text-ink-gray-5'">
              <input v-model="f.saveContacts" type="checkbox" class="mt-0.5" :disabled="!memberEmail" data-testid="one-save-contacts" />
              <span>Save {{ inviteName }}'s email to the host's Google Contacts<span class="mt-0.5 block text-xs text-ink-gray-6">So Google Meet shows who they are when they join.</span></span>
            </label>
          </div>
          </template>
        </template>
        <template v-if="isOne && f.vc === 'one_now' && !event">
          <label class="text-ink-gray-6">Length</label>
          <FormControl v-model="f.duration" type="select" :options="DURATIONS" class="w-40" data-testid="one-duration" />
        </template>
        <template v-if="!(isOne && f.vc === 'one_now' && !event)">
        <label class="text-ink-gray-6">Date &amp; Time <span class="text-ink-red-5">*</span></label>
        <!-- date keeps its width next to the two times (it used to shrink to nothing); end time offers only times after the start (as Frappe CRM) -->
        <!-- after the meeting the time it happened stays as it is (to meet again: create a new event) -->
        <div class="grid gap-2" :class="[f.allDay ? 'grid-cols-1' : 'grid-cols-2 sm:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem]', over ? 'opacity-60' : '']" :inert="over || undefined" :title="over ? 'The meeting has taken place' : undefined" data-testid="event-when">
          <FormControl v-model="f.date" type="date" format="MMM D, YYYY" :min="todayIso()" class="col-span-full min-w-0 sm:col-span-1 [&_input]:w-full" data-testid="event-date" />
          <template v-if="!f.allDay || timed">
            <FormControl v-model="f.startT" type="time" :format="TIME_FORMAT" :options="timeOptions({ date: f.date, keep: f.startT })" class="min-w-0 [&_input]:w-full" data-testid="event-start" />
            <FormControl v-if="!timed" v-model="f.endT" type="time" :format="TIME_FORMAT" :options="timeOptions({ after: f.startT, keep: f.endT })" class="min-w-0 [&_input]:w-full" data-testid="event-end" />
            <FormControl v-else v-model="f.duration" type="select" :options="DURATIONS" class="min-w-0" data-testid="one-duration" />
          </template>
        </div>
        </template>
        <template v-if="!clientId && f.type !== 'Internal Meeting'">
          <label class="text-ink-gray-6">Linked With <span class="text-ink-red-5">*</span></label>
          <Combobox v-model="f.clientId" :options="linkable" placeholder="Add a Prospect, Lead or Registered BA" :disabled="over" />
        </template>
        <template v-if="groupPeople.length > 1 && !isOne">
          <label class="text-ink-gray-6">Client Name</label>
          <MultiSelect v-model="f.clientNames" :options="groupPeople.map((p) => ({ label: p, value: p }))" placeholder="Select Client" :inert="over || undefined" :class="over ? 'opacity-60' : ''" />
        </template>
        <label class="text-ink-gray-6">Attendees</label>
        <div :inert="over || undefined" :class="over ? 'opacity-60' : ''"><AttendeePicker v-model="f.attendees" :options="attendeeOptions" /></div>
        <template v-if="timed && !event?.cancelled && !over">
          <span />
          <div class="-mt-2 space-y-1.5 text-sm" data-testid="one-availability">
            <p v-if="avail.loading" class="text-ink-gray-5">Checking calendars…</p>
            <p v-else-if="!avail.busy.length" class="flex flex-wrap items-center gap-2"><span class="text-ink-green-7" data-testid="avail-free">Everyone is free</span><button v-if="avail.day" type="button" class="text-ink-gray-6 underline hover:text-ink-gray-8" data-testid="avail-day-toggle" @click="showDay = !showDay">{{ showDay ? 'Hide the day' : "See everyone's day" }}</button></p>
            <div v-else class="rounded-4 bg-surface-amber-1 px-2.5 py-1.5 text-ink-amber-8" data-testid="avail-busy">
              <p v-for="b in avail.busy" :key="b.userId">{{ clashText(b) }}</p>
              <!-- the next times everyone is free: one click moves the meeting there -->
              <p v-if="avail.slots?.length" class="mt-1 flex flex-wrap items-center gap-1.5">Free for everyone:
                <button v-for="(t, i) in avail.slots" :key="t" type="button" class="rounded-full border border-outline-gray-2 bg-white px-2 py-0.5 text-ink-gray-8 hover:bg-surface-gray-1" :data-testid="i === 0 ? 'avail-use' : 'avail-slot'" @click="useSlot(t)">{{ slotLabel(t) }}</button>
              </p>
              <p v-else class="mt-0.5">Nobody is free together in the next 5 working days.</p>
            </div>
            <!-- everyone's day: who is busy when; a click on a free spot moves the meeting there -->
            <AvailabilityDay v-if="avail.day && !avail.loading && (avail.busy.length || showDay)" :day="avail.day" :start="availStart" :duration="Number(f.duration)" :clash="avail.busy.length > 0" @pick="useSlot" />
            <p v-if="showAsk" class="text-ink-gray-6" data-testid="ask-tl-line">
              <template v-if="asked">Your Team Leader has been asked to add Admin.</template>
              <template v-else-if="askAdmin">Your Team Leader will be asked to add Admin when you save. <button type="button" class="underline" @click="askAdmin = false">Undo</button></template>
              <template v-else>Need Admin in this meeting? Ask your Team Leader. <button type="button" class="font-medium text-ink-gray-8 underline" data-testid="ask-tl" @click="askTl">Ask TL</button></template>
            </p>
          </div>
        </template>
        <template v-if="!afterCall && f.vc !== 'one_now' && !over">
          <label class="self-start pt-1.5 text-ink-gray-6">Notifications</label>
          <EventNotifications v-model="f.notifications" />
        </template>
        <MeetingRows v-if="event && meetingEvent" :event="event" :auto-upload="autoUpload" @recording="(o) => (rec = o)" />
        <label class="self-start pt-1.5 text-ink-gray-6">Description</label>
        <FormControl v-model="f.description" type="textarea" :placeholder="over ? 'What was discussed, what was agreed, the next step.' : 'Add Description.'" :rows="3" data-testid="event-description" />
      </div>
      <div class="flex items-center gap-2 text-sm text-ink-gray-5">
        <span class="size-2 rounded-full" :class="dot[EVENT_COLOR[f.type]]" />
        {{ f.type }}<span v-if="client"> · linked to {{ clientName(client) }} ({{ stageLabel(client.stage) }})</span>
      </div>
      <p v-if="busyClash && !over" class="flex items-center gap-1.5 rounded-4 bg-surface-amber-2 px-3 py-1.5 text-sm text-ink-amber-8" data-testid="busy-warning"><span class="lucide-triangle-alert size-4" />{{ OVERLAP_WARNING }}</p>
      <p v-if="error" class="text-sm text-ink-red-7">{{ error }}</p>
      <!-- cancelling: the reason opens at the bottom, next to the buttons (product owner, 31 Dec 2026); the buttons below become
           Keep the meeting / Cancel meeting -->
      <div v-if="cancelling" class="space-y-2 rounded-6 border border-outline-red-2 bg-surface-red-1 p-3" data-testid="meeting-cancel">
        <label class="block text-sm text-ink-gray-8">Why is this meeting cancelled? <span class="text-ink-red-5">*</span></label>
        <FormControl v-model="cancelReason" type="textarea" :rows="2" placeholder="Reason" data-testid="meeting-cancel-reason" />
      </div>
    </div>
    <RecordingPanel v-if="rec && event" :key="event.id" :event="event" :autoplay="rec.autoplay" class="border-t pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0" @close="rec = null" />
    </div>
    <template #actions>
      <div v-if="stage === 'result'" class="flex flex-wrap justify-end gap-2">
        <Button label="Done" data-testid="meeting-done" @click="done" />
        <Button v-if="made?.meeting?.kind === 'one_now'" label="Join now" icon-right="lucide-arrow-up-right" data-testid="one-join" @click="joinNow" />
        <Button v-if="readyPerson" variant="solid" :label="readySendLabel" data-testid="ready-send" @click="sendToClient" />
      </div>
      <div v-else-if="stage === 'compose' || stage === 'clash'" />
      <div v-else-if="cancelling" class="flex flex-wrap justify-end gap-2">
        <Button label="Keep the meeting" data-testid="meeting-cancel-keep" @click="cancelling = false" />
        <Button variant="solid" theme="red" label="Cancel meeting" :disabled="!cancelReason.trim()" :loading="saving" data-testid="meeting-cancel-confirm" @click="confirmCancel" />
      </div>
      <div v-else class="flex flex-wrap justify-end gap-2">
        <Button v-if="!viewOnly && event && canCancelMeeting(event) && !cancelling && !over" class="mr-auto" theme="red" variant="ghost" label="Cancel meeting" data-testid="meeting-cancel-open" @click="cancelling = true" />
        <!-- Bulk Meet: reasons typed after the meet are saved here, in place of Close (21 Dec 2026) -->
        <template v-if="isBulkEvent && bulkDirty">
          <Button label="Cancel" data-testid="bulk-reasons-cancel" @click="bulkRef?.discardDrafts()" />
          <Button variant="solid" :label="bulkDirty === 1 ? 'Save' : `Save ${bulkDirty} reasons`" data-testid="bulk-reasons-save" @click="bulkRef?.saveDrafts()" />
        </template>
        <template v-else>
          <Button v-if="showRecordLink && event?.clientId" variant="ghost" icon-right="lucide-arrow-up-right" label="Open client record" data-testid="event-open-record" @click="openRecord" />
          <Button :label="isBulkEvent || viewOnly ? 'Close' : 'Cancel'" @click="cancel" />
        </template>
        <Button v-if="!isBulkEvent && !viewOnly" variant="solid" :label="submitText" :loading="saving" :disabled="event?.cancelled" data-testid="event-submit" @click="submit" />
      </div>
    </template>
  </Dialog>
</template>
