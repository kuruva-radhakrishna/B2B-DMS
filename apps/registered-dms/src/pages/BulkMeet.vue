<script setup>
// One bulk meet: Events → Bulk Meet → the meet (product owner, 28 Dec 2026: bulk meets live in Events, Defaults included).
//   Header: topic, status pill, one line of facts, the session switcher of a recurring meet; for Admin the joining details on
//   one line before and during the meet ("Copy all", the host link behind "Show"). Edit (primary) and More (Duplicate · Send
//   circular · Cancel meet).
//   Tabs (30 Dec 2026: the same four everywhere, the same header on every tab): Overview · People (registrations before
//   the meet, the live board while it runs, attendance after) · Messages (Admin) · Recording (after the meet).
//   One set of people everywhere: Overview, the session counts and People all count the people the People tab lists.
// Everyone who can see the meet (its "Who can invite", Admin always) opens it, and sees their own people and their team's.
import { computed, ref, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, Dropdown, toast } from 'frappe-ui'
import { useDb } from '@/stores/db'
import PageHeader from '@/components/PageHeader.vue'
import CancelMeetDialog from '@/components/meetings/CancelMeetDialog.vue'
import ScheduleEditor from '@/components/meetings/ScheduleEditor.vue'
import PersonSelect from '@mh/core-ui/components/PersonSelect.vue'
import { meetById, refreshMeets, meetFacts, teamRows, ownerRows, meetPickerPeople, canManageBulkMeets, meetLinks, meetStatusOf, pullMeet, scheduleStatus, updateMeetSchedule, loadDirectory, bulkPeopleLink, bulkMeetEventsOf, meetVisibleTo, canInviteFor, bulkMeetPill, inviterNames, recordingState, nearRegistrationLimit, attendanceState, meetRecordingNeed, canUploadMeetRecording, sessionsOf, bulkViewRows, bulkViewPeopleBefore } from '@/services/meetings'
import { teamOf } from '@mh/core-ui/dash/admin.js'
import UploadRecording from '@/components/meetings/UploadRecording.vue'
import MeetingFiles from '@/components/meetings/MeetingFiles.vue'
import BulkMeetPeople from '@/components/meetings/BulkMeetPeople.vue'
import { RECORDING_MISSING, RECORDING_NO_SHOW, RECORDING_BLOCK_TEXT } from '@mh/core-ui/meet/recording.js'
import MeetStatusPill from '@mh/core-ui/meet/MeetStatusPill.vue'
import SeriesScopeDialog from '@mh/core-ui/meet/SeriesScopeDialog.vue'
import { seriesSummary, isUpcomingSession } from '@mh/core-ui/meet/recurrence.js'
import { meetRange } from '@mh/core-ui/meet/time.js'
import { isAdmin, isSupervisor } from '@/services/access'
import { isPortalTrainingMeet, audienceLabel, fullDate, clock12, formatMeetingId, WHO_MODES, ITEM_KINDS, dayMonth, wdDayMonth } from '@mh/core-ui/meet/bulk.js'
import { funnelOf, qualityOf } from '@mh/core-ui/meet/funnel.js'
import { meetWhen } from '@mh/core-ui/meet/rules.js'

const props = defineProps({ meetId: String })
const db = useDb(); const route = useRoute(); const router = useRouter()
const loading = ref(true)
onMounted(async () => {
  await refreshMeets(); loading.value = false
  if (meet.value?.status === 'ended') await pullMeet(props.meetId) // attendance and recordings now (the background job also does it)
  if (manage.value) loadDirectory()
})
const meet = computed(() => { const m = meetById(props.meetId); return m && (isAdmin() || meetVisibleTo(m)) ? m : null })
const role = computed(() => db.me?.role)
const admin = computed(() => isAdmin())
const manage = computed(() => canManageBulkMeets()) // edit / duplicate / cancel (this website's Admin)
const status = computed(() => (meet.value ? meetStatusOf(meet.value) : ''))
const pill = computed(() => bulkMeetPill(meet.value))
const ended = computed(() => meet.value?.status === 'ended')
// V4 §3.2: the recording's state (Processing → Ready → Not available); V4 §3.5: Admin is told when Zoom's limit is near
const recState = computed(() => (meet.value && ended.value ? recordingState({ meet: meet.value }) : null))
const recNeed = computed(() => meetRecordingNeed(meet.value)) // every meeting must have a recording (28 Dec 2026)
const canUpload = computed(() => canUploadMeetRecording(meet.value))
const nearLimit = computed(() => admin.value && nearRegistrationLimit(meet.value) && meet.value?.status === 'scheduled')
const attState = computed(() => (meet.value ? attendanceState(meet.value.meetId) : 'none'))
// read again while the attendance or the recording is on its way
let poll = null
watch(() => ended.value && (attState.value === 'preparing' || recState.value === 'processing'), (on) => { clearInterval(poll); poll = on ? setInterval(() => pullMeet(props.meetId), 15000) : null }, { immediate: true })
onBeforeUnmount(() => clearInterval(poll))

// ---------------------------------------------------------------- tabs: always the same names and order (30 Dec 2026)
const TABS = computed(() => [
  { value: 'overview', label: 'Overview' },
  ...(meet.value && meet.value.status !== 'cancelled' ? [{ value: 'people', label: 'People' }] : []),
  ...(admin.value ? [{ value: 'messages', label: 'Messages' }] : []),
  { value: 'recording', label: 'Recording', disabled: !ended.value, hint: 'Available after the meet' },
])
const tab = computed({ get: () => (TABS.value.some((t) => t.value === route.query.tab && !t.disabled) ? route.query.tab : 'overview'), set: (v) => router.replace({ query: { ...route.query, tab: v, filter: undefined, ids: undefined, from: undefined } }) })
const onPeople = computed(() => tab.value === 'people') // the list gets the room: its own scroll
// whose people (TL and above): one picker for Overview and People, kept in the address (?owner=)
const sup = computed(() => isSupervisor())
// joining details: only while they are useful (before the meet and while it runs)
const showJoining = computed(() => admin.value && ['scheduled', 'live'].includes(meet.value?.status))

// ---------------------------------------------------------------- header facts and joining details
const when = computed(() => (meet.value ? meetRange(meet.value.start, meet.value.duration) : ''))
const whoText = computed(() => {
  const w = meet.value?.whoCanInvite; if (!w) return ''
  if (w.mode === 'all') return 'All employees'
  const n = inviterNames(meet.value.audience, w).length
  return `${WHO_MODES.find((x) => x.value === w.mode).label} · ${n} ${n === 1 ? 'employee' : 'employees'}`
})
const hostLink = ref('')
async function showHost() { const r = await meetLinks(props.meetId); if (r.ok) hostLink.value = r.hostStartLink; else toast.error(r.message) }
async function copy(text, what = 'Copied') { try { await navigator.clipboard.writeText(text) } catch { /* plain http on a LAN address */ } toast.success(what) }
const joiningText = computed(() => {
  const m = meet.value; if (!m) return ''
  return [`${m.topic}`, `${fullDate(m.start)}, ${clock12(m.start)} IST (${m.duration} min)`, `Join: ${m.commonJoinLink}`, `Meeting ID: ${formatMeetingId(m.meetingNumber)}`, `Passcode: ${m.passcode}`].join('\n')
})

// ---------------------------------------------------------------- actions: Edit + More (V3 §9.1)
const cancelOpen = ref(false)
// product owner 28 Dec 2026: recurring meets - the other dates, and "this session or all upcoming" before Edit
const sessions = computed(() => (meet.value?.seriesId ? sessionsOf(meet.value) : []))
const inViewOf = (id) => new Set(bulkViewRows(id).map((r) => r.clientId)) // the people the People tab lists
const attendedIn = computed(() => Object.fromEntries(sessions.value.filter((m) => m.status === 'ended').map((m) => { const v = inViewOf(m.meetId); return [m.meetId, meetFacts(m.meetId).filter((f) => f.attended === true && v.has(f.client?.id)).length] })))
// session switcher: ‹ Session n of N › and a list of every date (replaces the long strip of chips)
const sessionIdx = computed(() => sessions.value.findIndex((m) => m.meetId === meet.value?.meetId))
const sessionNote = (m) => (m.status === 'ended' ? `${attendedIn.value[m.meetId] || 0} attended` : m.status === 'live' ? 'Live now' : m.status === 'cancelled' ? 'Cancelled' : 'Upcoming')
const goSession = (id) => { if (id) router.push({ path: `/events/bulk/${id}`, query: { tab: route.query.tab, owner: route.query.owner } }) }
const sessionMenu = computed(() => sessions.value.map((m, i) => ({ label: `${i + 1}. ${wdDayMonth(m.start)} · ${sessionNote(m)}`, icon: m.meetId === meet.value?.meetId ? 'lucide-check' : 'lucide-calendar', onClick: () => goSession(m.meetId) })))
const scopeOpen = ref(false)
const goEdit = (scope) => router.push({ path: `/events/bulk/${props.meetId}/edit`, query: scope ? { scope } : {} })
const edit = () => (meet.value.seriesId && isUpcomingSession(meet.value) ? (scopeOpen.value = true) : goEdit())
function sendCircular() {
  const m = meet.value
  const title = `${m.type} meet: ${m.topic} – ${fullDate(m.start)}`
  const body = [
    `<p><b>${m.type} meet: ${m.topic}</b></p>`,
    `<p>${fullDate(m.start)}, ${clock12(m.start)} IST · Audience: ${audienceLabel(m.audience)}</p>`,
    '<p>How to invite your clients:</p><ol><li>When you call a client, ask if they would like to join.</li><li>Add a <b>Bulk Meet</b> event for each interested client.</li>',
    '<li>Register each person in that event and send their own link.</li><li>On the meet day, call them before the start.</li></ol>',
    `<p>Registration closes ${fullDate(m.registrationClosesAt || m.start)}, ${clock12(m.registrationClosesAt || m.start)} IST.</p>`,
  ].join('')
  const people = inviterNames(m.audience, m.whoCanInvite).map((n) => (n.match(/\((MHF\d+)\)/) || [])[1]).filter(Boolean)
  try { sessionStorage.setItem('mh-circular-draft', JSON.stringify({ title, html: body, people, from: 'bulk-meet' })) } catch { /* private mode: opens empty */ }
  router.push({ path: '/circulars', query: { new: '1' } })
}
const moreMenu = computed(() => [
  { label: 'Duplicate', icon: 'lucide-copy', onClick: () => router.push(`/events/bulk/${props.meetId}/duplicate`) },
  { label: 'Send circular', icon: 'lucide-megaphone', onClick: sendCircular },
  ...(meet.value?.status === 'scheduled' ? [{ label: 'Cancel meet', icon: 'lucide-circle-x', theme: 'red', onClick: () => (cancelOpen.value = true) }] : []),
])

// ---------------------------------------------------------------- Overview (V3 §9.2): every number opens the People tab
const who = computed({ get: () => String(route.query.owner || ''), set: (v) => router.replace({ query: { ...route.query, owner: v || undefined, ids: undefined, from: undefined } }) })
const pickerPeople = computed(() => (meet.value ? meetPickerPeople(props.meetId) : []))
// searchable by name or employee ID, grouped by team (Admin can see 100+ people)
const pickerUsers = computed(() => pickerPeople.value.map((p) => db.userById(p.id) || { id: p.id, name: p.name }))
const owners = computed(() => (who.value ? new Set([who.value]) : null))
const inView = computed(() => (meet.value ? inViewOf(props.meetId) : new Set()))
const facts = computed(() => (meet.value ? meetFacts(props.meetId, owners.value).filter((f) => inView.value.has(f.client?.id)) : []))
const funnel = computed(() => funnelOf(facts.value))
const quality = computed(() => qualityOf(facts.value))
const open = (ids, label) => { if (ids?.length) router.push(bulkPeopleLink(props.meetId, ids, label)) }
const pick = (f) => { const l = facts.value.filter(f); return { n: l.length, ids: l.map((x) => x.id) } }
// before the meet the numbers come from the People tab's own rows, so both always agree (30 Dec 2026): Interested leaves out
// "Not interested in this meet"; Registered is registered with Zoom (a refused registration is "Failed", not registered)
const peopleBefore = computed(() => (meet.value && !ended.value ? bulkViewPeopleBefore(props.meetId, bulkViewRows(props.meetId).filter((r) => !who.value || r.owner === who.value)) : []))
const REG = (x) => ['not_sent', 'sent', 'send_failed'].includes(x.state)
const FAILED = (x) => x.state === 'reg_failed' || x.state === 'send_failed'
const IN = (x) => x.state !== 'not_interested'
const pickP = (list, f) => { const l = list.filter(f); return { n: l.length, ids: l.map((x) => x.inviteId || x.eventId) } }
const interested = computed(() => pickP(peopleBefore.value, IN))
const daysLeft = computed(() => (meet.value && !ended.value && meet.value.status !== 'cancelled' ? Math.max(0, Math.ceil((meet.value.start - Date.now()) / 86400000)) : null))
const nextItem = computed(() => {
  const i = (meet.value?.schedule || []).filter((x) => x.on && Number.isFinite(x.at) && x.at > Date.now()).sort((a, b) => a.at - b.at)[0]
  return i ? `${dayMonth(i.at)}, ${clock12(i.at)} – ${ITEM_KINDS[i.kind]?.label || i.kind}` : null
})
const readiness = computed(() => [
  { key: 'interested', label: 'Interested', v: interested.value, sub: '' },
  { key: 'registered', label: 'Registered', v: pickP(peopleBefore.value, REG), sub: pctOf(pickP(peopleBefore.value, REG).n, interested.value.n) },
  { key: 'linkSent', label: 'Link sent', v: pickP(peopleBefore.value, (x) => x.state === 'sent') },
  { key: 'failed', label: 'Failed', v: pickP(peopleBefore.value, FAILED), red: true },
])
const pctOf = (n, d) => (d ? `${Math.round((n / d) * 100)}% of ${d}` : '')
const steps = computed(() => {
  const f = funnel.value
  return [
    { key: 'registered', label: 'Registered', v: f.invited, sub: '' },
    { key: 'linkSent', label: 'Link sent', v: f.linkSent, sub: pctOf(f.linkSent.n, f.invited.n) },
    { key: 'attended', label: 'Attended', v: f.attended, sub: pctOf(f.attended.n, f.linkSent.n) },
    { key: 'followed', label: 'Followed up', v: f.followedUp, sub: pctOf(f.followedUp.n, f.attended.n) },
  ]
})
// time in the meet: one 100% bar (Full / Partial / Brief / Not known) and where the attendance came from
const time = computed(() => {
  const att = facts.value.filter((f) => f.attended === true)
  const seg = [['Full', (f) => f.level === 'Full', 'bg-surface-green-7'], ['Partial', (f) => f.level === 'Partial', 'bg-surface-green-4'], ['Brief', (f) => f.level === 'Brief', 'bg-surface-amber-4'], ['Not known', (f) => !f.level, 'bg-surface-gray-4']]
    .map(([label, test, cls]) => { const l = att.filter(test); return { label, cls, n: l.length, ids: l.map((x) => x.id), pct: att.length ? (l.length / att.length) * 100 : 0 } })
  const src = [['Zoom', (f) => f.attended === true && f.attSource === 'tracked'], ['Matched', (f) => f.attended === true && f.attSource === 'confirmed' && !!f.invite.attendance?.matchedName], ['Marked by RM', (f) => f.attended === true && f.attSource === 'confirmed' && !f.invite.attendance?.matchedName], ['To confirm', (f) => f.toConfirm]]
    .map(([label, test]) => { const l = facts.value.filter(test); return { label, n: l.length, ids: l.map((x) => x.id) } })
  return { total: att.length, seg, src, avg: quality.value.avgMinutes }
})
const byTeam = ref(role.value === 'Admin' || role.value === 'VP' || role.value === 'President')
const beforeRows = computed(() => {
  const by = new Map()
  for (const x of peopleBefore.value) { const k = byTeam.value ? teamOf((id) => db.userById(id), x.owner) || 'No team' : x.owner || ''; if (!by.has(k)) by.set(k, []); by.get(k).push(x) }
  return [...by.entries()].map(([id, l]) => ({ id, name: byTeam.value ? id : db.userById(id)?.name || 'Not assigned', interested: pickP(l, IN), registered: pickP(l, REG), linkSent: pickP(l, (x) => x.state === 'sent'), failed: pickP(l, FAILED) })).sort((a, b) => a.name.localeCompare(b.name))
})
const teams = computed(() => (!ended.value ? beforeRows.value : (byTeam.value ? teamRows(facts.value) : ownerRows(facts.value)).map((r) => {
  const all = facts.value.filter((f) => (byTeam.value ? f.team === r.id : f.owner === r.id))
  const groups = bulkMeetEventsOf(props.meetId).filter((e) => { const c = db.clientById(e.clientId); return c && all.some((f) => f.client?.id === c.id) })
  const fl = all.filter((f) => f.sent?.state === 'failed' || f.invite.state === 'failed')
  return { ...r, groups: { n: groups.length, ids: groups.map((e) => e.id) }, failed: { n: fl.length, ids: fl.map((f) => f.id) } }
})))
const teamCols = computed(() => (ended.value
  ? [['registered', 'Registered', (r) => r.funnel.invited], ['linkSent', 'Link sent', (r) => r.funnel.linkSent], ['attended', 'Attended', (r) => r.funnel.attended], ['followed', 'Followed up', (r) => r.funnel.followedUp]]
  : [['interested', 'Interested', (r) => r.interested], ['registered', 'Registered', (r) => r.registered], ['linkSent', 'Link sent', (r) => r.linkSent], ['failed', 'Failed', (r) => r.failed]]))

// ---------------------------------------------------------------- Messages (V3 §9.2): the timeline with live status; future items editable
const sched = ref([])
watch(() => meet.value?.schedule, (v) => { sched.value = JSON.parse(JSON.stringify(v || [])) }, { immediate: true, deep: true })
const schedDirty = computed(() => JSON.stringify(sched.value) !== JSON.stringify(meet.value?.schedule || []))
const savingSched = ref(false)
async function saveSchedule() {
  savingSched.value = true; const r = await updateMeetSchedule(props.meetId, sched.value); savingSched.value = false
  if (!r.ok) toast.error(r.message); else toast.success('Schedule saved')
}
const sends = computed(() => {
  const ids = new Set(db.meetInvites.filter((i) => i.meetId === props.meetId).map((i) => i.id))
  const inMeet = (m) => (m.meetInviteIds || [m.meetInviteId]).find((id) => ids.has(id)) // a series invitation covers every date
  const rows = []
  for (const [ch, list] of [['WhatsApp', db.wa], ['Email', db.emails]]) {
    const mine = list.filter((m) => inMeet(m) && String(m.template || '').startsWith('bulk_meet_invite')) // sent by an RM or by the website (30 Dec 2026: both count)
    const st = (re) => mine.filter((m) => re.test(m.status || ''))
    const fl = st(/Failed|Invalid|Not on WhatsApp|Bounced/)
    rows.push({ ch, sent: mine.length, delivered: st(/Delivered|Read|Opened/).length, read: st(/Read|Opened/).length, failed: fl.length, failedIds: [...new Set(fl.map(inMeet))] })
  }
  return rows
})
// V3 §13.2: what fires next (with the demo clock, jump to see each one go out)
const nextUp = computed(() => {
  const m = meet.value; if (!m || m.status === 'cancelled') return []
  const now = Date.now(); const end = m.start + m.duration * 60000
  return (m.schedule || []).filter((i) => i.on && !(i.kind === 'thankYou' && i.mode === 'after' ? m.status === 'ended' : !Number.isFinite(i.at) || i.at <= now)).map((i) => ({ id: i.id, at: i.kind === 'thankYou' && i.mode === 'after' ? end : i.at, after: i.kind === 'thankYou' && i.mode === 'after', label: ITEM_KINDS[i.kind]?.label || i.kind })).sort((a, b) => a.at - b.at).slice(0, 5)
})
const inDays = (t) => { const d = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000); return d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days` }
const templatesUsed = computed(() => [meet.value?.messages?.waTemplatePersonal, meet.value?.messages?.waTemplateCommon].filter(Boolean).join(' · '))

// ---------------------------------------------------------------- Recording (V3 §9.2)
// 30 Dec 2026: played here, on the Recording tab, by everyone who can open the meet (canPlayRecording); no copy in the
// Document Repository. Admin keeps Hide, Download and Upload.
</script>
<template>
  <div class="flex h-full flex-col">
    <PageHeader :crumbs="[{ label: 'Events', to: '/events' }, { label: 'Bulk Meet', to: '/events/bulk' }, { label: meet?.topic || 'Meet' }]">
      <template v-if="manage && meet" #right>
        <Button v-if="meet.status === 'scheduled'" variant="solid" label="Edit" icon-left="lucide-pencil" data-testid="meet-edit" @click="edit" />
        <Dropdown :options="moreMenu" align="end"><Button label="More" icon-right="lucide-chevron-down" data-testid="meet-more" /></Dropdown>
      </template>
    </PageHeader>
    <div v-if="!meet" class="p-8 text-center text-base text-ink-gray-6">{{ loading ? 'Loading…' : 'This bulk meet does not exist.' }}</div>
    <div v-else class="dms-scroll min-h-0 flex-1 overflow-y-auto" :class="onPeople && 'flex flex-col sm:overflow-hidden'">
      <!-- header: the same on every tab (30 Dec 2026). Title + pills · one line of facts · series switcher · joining details -->
      <section class="shrink-0 space-y-2.5 border-b border-outline-gray-1 px-5 py-4" data-testid="meet-header">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h1 class="text-xl font-semibold text-ink-gray-9">{{ meet.topic }}</h1>
            <span v-if="isPortalTrainingMeet(meet)" class="shrink-0 whitespace-nowrap rounded-full bg-surface-blue-1 px-2 py-0.5 text-xs font-normal text-ink-blue-8" data-testid="meet-type-pill">Portal Training</span>
            <MeetStatusPill :text="status === 'Cancelled' ? 'Cancelled' : pill.text" :tone="status === 'Cancelled' ? 'cancelled' : pill.tone" :title="status" data-testid="meet-status" />
            <MeetStatusPill v-if="recNeed === 'missing'" :text="RECORDING_MISSING" tone="failed" data-testid="recording-missing-pill" />
          </div>
          <p class="mt-1 text-base text-ink-gray-7" data-testid="meet-audience">{{ when }} · {{ meet.type }} · {{ audienceLabel(meet.audience) }} · {{ whoText }}</p>
          <p v-if="meet.status === 'cancelled'" class="mt-1 text-sm text-ink-red-7">Cancelled<span v-if="meet.cancelReason">: {{ meet.cancelReason }}</span></p>
        </div>
        <!-- recurring meet: ‹ Session n of N › · every date in a menu · how the series works -->
        <div v-if="meet.seriesId && sessions.length" class="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-testid="meet-series">
          <div class="flex items-center rounded-6 border border-outline-gray-2" data-testid="session-switcher">
            <button type="button" class="flex h-7 w-7 items-center justify-center text-ink-gray-6 enabled:hover:bg-surface-gray-2 disabled:opacity-40" :disabled="sessionIdx <= 0" aria-label="Previous session" data-testid="session-prev" @click="goSession(sessions[sessionIdx - 1]?.meetId)"><span class="lucide-chevron-left size-4" /></button>
            <Dropdown :options="sessionMenu" align="start">
              <button type="button" class="flex h-7 items-center gap-1.5 border-x border-outline-gray-2 px-2.5 text-sm text-ink-gray-8 hover:bg-surface-gray-2" data-testid="session-menu">Session {{ sessionIdx + 1 }} of {{ sessions.length }}<span class="lucide-chevron-down size-3.5 text-ink-gray-5" /></button>
            </Dropdown>
            <button type="button" class="flex h-7 w-7 items-center justify-center text-ink-gray-6 enabled:hover:bg-surface-gray-2 disabled:opacity-40" :disabled="sessionIdx >= sessions.length - 1" aria-label="Next session" data-testid="session-next" @click="goSession(sessions[sessionIdx + 1]?.meetId)"><span class="lucide-chevron-right size-4" /></button>
          </div>
          <span class="text-sm text-ink-gray-6">{{ seriesSummary(db.meetCache, meet) }} · {{ meet.registration === 'all' ? 'one registration covers all sessions' : 'registration is for one session' }}</span>
        </div>
        <!-- V4 §3.5: Zoom Large Meeting 500: 495 registrations (hosts included in the 500) -->
        <p v-if="nearLimit" class="flex items-center gap-2 rounded-6 bg-surface-amber-1 px-3 py-1.5 text-sm text-ink-amber-8" role="status" data-testid="meet-near-limit">
          <span class="lucide-triangle-alert size-4 shrink-0" aria-hidden="true" />Close to Zoom's limit of 495 registrations. {{ Number(meet.registrationCount).toLocaleString('en-IN') }} registered so far.
        </p>
        <p v-if="attState === 'preparing'" class="flex items-center gap-2 text-sm text-ink-gray-7" role="status" data-testid="meet-preparing">
          <span class="lucide-loader-circle size-4 animate-spin text-ink-gray-5" aria-hidden="true" />Preparing attendance… (usually 2 minutes)
        </p>
        <!-- joining details (Admin), one compact line, only before the meet and while it runs -->
        <div v-if="showJoining" class="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-6 bg-surface-gray-1 px-3 py-2 text-sm" data-testid="meet-joining">
          <span v-for="r in [['Link', meet.commonJoinLink, 'meet-common'], ['Meeting ID', formatMeetingId(meet.meetingNumber), 'meet-id'], ['Passcode', meet.passcode, 'meet-passcode']]" :key="r[0]" class="flex min-w-0 items-center gap-1.5">
            <span class="text-ink-gray-5">{{ r[0] }}</span>
            <span class="min-w-0 max-w-[18rem] truncate tabular-nums text-ink-gray-8" :data-testid="r[2]" :title="r[1]">{{ r[1] }}</span>
            <button type="button" class="shrink-0 text-ink-gray-5 hover:text-ink-gray-9" :aria-label="`Copy ${r[0]}`" @click="copy(r[1])"><span class="lucide-copy size-3.5" /></button>
          </span>
          <span class="flex min-w-0 items-center gap-1.5">
            <span class="text-ink-gray-5">Host link</span>
            <template v-if="hostLink"><span class="min-w-0 max-w-[14rem] truncate text-ink-gray-8" data-testid="meet-host" :title="hostLink">{{ hostLink }}</span><button type="button" class="shrink-0 text-ink-gray-5 hover:text-ink-gray-9" aria-label="Copy host link" @click="copy(hostLink)"><span class="lucide-copy size-3.5" /></button></template>
            <button v-else type="button" class="text-ink-gray-7 underline hover:text-ink-gray-9" data-testid="meet-host-show" @click="showHost">Show</button>
          </span>
          <Button size="sm" class="ml-auto" label="Copy all" icon-left="lucide-copy" data-testid="meet-copy-joining" @click="copy(joiningText, 'Joining details copied')" />
        </div>
      </section>

      <!-- tabs: always Overview · People · Messages · Recording; the person picker sits here for Overview and People -->
      <nav class="flex shrink-0 items-center gap-5 overflow-x-auto overflow-y-hidden border-b border-outline-gray-1 px-5" role="tablist">
        <button v-for="t in TABS" :key="t.value" role="tab" :aria-selected="tab === t.value" :disabled="t.disabled" :title="t.disabled ? t.hint : undefined" class="-mb-px whitespace-nowrap border-b-2 py-2.5 text-base disabled:cursor-not-allowed disabled:text-ink-gray-4" :class="tab === t.value ? 'border-ink-gray-9 font-medium text-ink-gray-9' : 'border-transparent text-ink-gray-6 enabled:hover:text-ink-gray-8'" :data-testid="`meet-tab-${t.value}`" @click="tab = t.value">{{ t.label }}</button>
        <div v-if="sup && (tab === 'overview' || onPeople)" class="ml-auto flex shrink-0 items-center py-1.5"><PersonSelect v-model="who" :people="pickerUsers" :users="db.users" :all-label="role === 'Admin' ? 'Everyone' : 'My team (all)'" :me-id="db.sessionUserId" class="w-60" data-testid="meet-picker" /></div>
      </nav>

      <!-- People: Registrations / Live / Attendance -->
      <div v-if="onPeople" class="flex min-h-0 flex-1 flex-col">
        <BulkMeetPeople :key="meet.meetId" :meet-id="meet.meetId" />
      </div>

      <!-- Overview -->
      <section v-else-if="tab === 'overview'" class="space-y-6 px-5 py-4" data-testid="meet-overview">
        <!-- before the meet: readiness -->
        <div v-if="!ended">
          <h2 class="mb-2 text-base font-semibold text-ink-gray-8">Readiness</h2>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="meet-readiness">
            <div v-for="k in readiness" :key="k.key" class="rounded-8 border border-outline-gray-2 px-3 py-2.5">
              <div class="text-sm text-ink-gray-6">{{ k.label }}</div>
              <button type="button" class="text-2xl font-semibold tabular-nums enabled:hover:underline" :class="k.red && k.v.n ? 'text-ink-red-7' : 'text-ink-gray-9'" :disabled="!k.v.n" :data-testid="`meet-count-${k.key}`" @click="open(k.v.ids, k.label)">{{ k.v.n }}</button>
              <div v-if="k.sub" class="text-xs text-ink-gray-5">{{ k.sub }}</div>
            </div>
            <div class="rounded-8 border border-outline-gray-2 px-3 py-2.5"><div class="text-sm text-ink-gray-6">Days left</div><div class="text-2xl font-semibold tabular-nums text-ink-gray-9" data-testid="meet-days-left">{{ daysLeft ?? '–' }}</div></div>
            <div class="rounded-8 border border-outline-gray-2 px-3 py-2.5"><div class="text-sm text-ink-gray-6">Next</div><div class="text-sm text-ink-gray-8" data-testid="meet-next-item">{{ nextItem || 'Nothing scheduled' }}</div></div>
          </div>
        </div>
        <!-- after the meet: people funnel, time in the meet, whole meeting -->
        <template v-else>
          <div>
            <h2 class="mb-2 text-base font-semibold text-ink-gray-8">People</h2>
            <div class="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="meet-funnel">
              <div v-for="st in steps" :key="st.key" class="rounded-8 border border-outline-gray-2 px-3 py-2.5">
                <div class="text-sm text-ink-gray-6">{{ st.label }}</div>
                <button type="button" class="text-2xl font-semibold tabular-nums text-ink-gray-9 enabled:hover:underline" :disabled="!st.v.n" :data-testid="`meet-count-${st.key}`" @click="open(st.v.ids, st.label)">{{ st.v.n }}</button>
                <div class="text-xs text-ink-gray-5">{{ st.sub }}</div>
              </div>
            </div>
          </div>
          <div class="grid gap-6 lg:grid-cols-2">
            <div>
              <h2 class="mb-2 text-base font-semibold text-ink-gray-8">Time in the meet</h2>
              <div v-if="time.total" class="flex h-3 w-full overflow-hidden rounded-full bg-surface-gray-2" data-testid="meet-time-bar" role="img" :aria-label="time.seg.map((x) => `${x.label} ${x.n}`).join(', ')">
                <div v-for="x in time.seg.filter((y) => y.n)" :key="x.label" :class="x.cls" :style="{ width: `${x.pct}%` }" />
              </div>
              <div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <button v-for="x in time.seg" :key="x.label" type="button" class="flex items-center gap-1.5 text-ink-gray-7 enabled:hover:underline" :disabled="!x.n" @click="open(x.ids, `Time: ${x.label}`)"><span class="size-2 rounded-full" :class="x.cls" />{{ x.label }} <b class="tabular-nums text-ink-gray-9">{{ x.n }}</b></button>
              </div>
              <p class="mt-2 text-sm text-ink-gray-7">Average time {{ time.avg == null ? '–' : `${time.avg} min` }} · Source:
                <template v-for="(x, i) in time.src" :key="x.label">{{ i ? ' · ' : '' }}<button type="button" class="enabled:underline" :disabled="!x.n" @click="open(x.ids, x.label)">{{ x.label }} {{ x.n }}</button></template>
              </p>
            </div>
            <div>
              <h2 class="mb-2 text-base font-semibold text-ink-gray-8">Whole meeting <span class="text-sm font-normal text-ink-gray-6">from Zoom · counts only</span></h2>
              <dl class="divide-y divide-outline-gray-1 text-base" data-testid="meet-totals">
                <div class="flex justify-between py-1.5"><dt class="text-ink-gray-7">Started · ended</dt><dd class="tabular-nums text-ink-gray-9">{{ meet.actualStart ? meetWhen(meet.actualStart).split(', ').slice(-1)[0] : '–' }} · {{ meet.actualEnd ? meetWhen(meet.actualEnd).split(', ').slice(-1)[0] : '–' }}</dd></div>
                <div class="flex justify-between py-1.5"><dt class="text-ink-gray-7">Length</dt><dd class="tabular-nums text-ink-gray-9">{{ meet.actualEnd ? `${Math.round((meet.actualEnd - meet.actualStart) / 60000)} min` : '–' }}</dd></div>
                <div class="flex justify-between py-1.5"><dt class="text-ink-gray-7">Participants</dt><dd class="tabular-nums text-ink-gray-9">{{ meet.totalParticipants ?? '–' }}</dd></div>
                <div class="flex justify-between py-1.5"><dt class="text-ink-gray-7">Peak at one time</dt><dd class="tabular-nums text-ink-gray-9">{{ meet.peakParticipants ?? '–' }}</dd></div>
              </dl>
            </div>
          </div>
        </template>
        <!-- by team (A–Z), numbers only, no ranking -->
        <div v-if="role !== 'IS'">
          <div class="mb-2 flex items-baseline justify-between gap-3">
            <h2 class="text-base font-semibold text-ink-gray-8">{{ byTeam ? 'By team' : 'By person' }} <span class="text-sm font-normal text-ink-gray-6">A–Z</span></h2>
            <div v-if="role === 'Admin' || role === 'VP' || role === 'President'" class="flex gap-1 text-sm">
              <button type="button" class="rounded-4 px-2 py-0.5" :class="byTeam ? 'bg-surface-gray-3 text-ink-gray-9' : 'text-ink-gray-6'" @click="byTeam = true">Teams</button>
              <button type="button" class="rounded-4 px-2 py-0.5" :class="!byTeam ? 'bg-surface-gray-3 text-ink-gray-9' : 'text-ink-gray-6'" @click="byTeam = false">People</button>
            </div>
          </div>
          <div class="dms-scroll overflow-x-auto rounded-8 border border-outline-gray-2">
            <table class="w-full min-w-[640px] text-sm" data-testid="meet-team-table">
              <thead class="text-left text-ink-gray-6"><tr class="border-b border-outline-gray-1"><th class="px-3 py-2 font-normal">{{ byTeam ? 'Team' : 'RM' }}</th><th v-for="c in teamCols" :key="c[0]" class="px-3 py-2 text-right font-normal">{{ c[1] }}</th><th v-if="ended" class="px-3 py-2 text-right font-normal">Avg min</th></tr></thead>
              <tbody>
                <tr v-for="r in teams" :key="r.id" class="border-b border-outline-gray-1 last:border-0" data-testid="meet-team-row">
                  <td class="px-3 py-2 text-ink-gray-8">{{ r.name }}<span v-if="!byTeam && db.userById(r.id)?.mhf_id" class="block text-xs tabular-nums text-ink-gray-5" data-testid="meet-team-id">{{ db.userById(r.id).mhf_id }}</span></td>
                  <td v-for="c in teamCols" :key="c[0]" class="px-3 py-2 text-right tabular-nums"><button type="button" class="text-ink-gray-9 enabled:hover:underline" :class="c[0] === 'failed' && c[2](r).n && 'text-ink-red-7'" :disabled="!c[2](r).n" @click="open(c[2](r).ids, `${r.name} · ${c[1]}`)">{{ c[2](r).n }}</button></td>
                  <td v-if="ended" class="px-3 py-2 text-right tabular-nums text-ink-gray-8">{{ r.quality.avgMinutes ?? '–' }}</td>
                </tr>
                <tr v-if="!teams.length"><td :colspan="teamCols.length + 2" class="px-3 py-3 text-ink-gray-6">Nobody in view is registered yet.</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Messages: the timeline with live status; future items can be changed -->
      <section v-else-if="tab === 'messages'" class="space-y-5 px-5 py-4" data-testid="meet-messages">
        <div>
          <div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 class="text-base font-semibold text-ink-gray-8">Messages and reminders</h2>
            <Button v-if="manage && schedDirty" variant="solid" label="Save schedule" :loading="savingSched" data-testid="schedule-save" @click="saveSchedule" />
          </div>
          <div v-if="nextUp.length" class="mb-3 rounded-8 border border-outline-gray-2 px-3 py-2.5" data-testid="meet-next-up">
            <div class="mb-1 text-sm font-medium text-ink-gray-8">Scheduled items · what fires next</div>
            <ol class="space-y-0.5 text-sm"><li v-for="x in nextUp" :key="x.id" class="grid grid-cols-[100px_150px_1fr] gap-2"><span class="text-ink-gray-6">{{ x.after ? 'after the meet' : inDays(x.at) }}</span><span class="tabular-nums text-ink-gray-7">{{ x.after ? '' : `${dayMonth(x.at)}, ${clock12(x.at)}` }}</span><span class="text-ink-gray-8">{{ x.label }}</span></li></ol>
          </div>
          <p v-if="!meet.schedule?.length" class="text-sm text-ink-gray-6">No messages or reminders are set for this meet.</p>
          <template v-else>
            <ScheduleEditor :schedule="sched" :start="meet.start" :duration="meet.duration" :meet="meet" :readonly="!manage || meet.status !== 'scheduled'" :status-of="(i) => scheduleStatus(meet, i)" @open="(x) => open(x.ids, x.label)" />
            <p class="mt-1 text-xs text-ink-gray-6">Items whose time has come are locked. Counts open the People tab.</p>
          </template>
        </div>
        <div>
          <h2 class="mb-1 text-base font-semibold text-ink-gray-8">Invitation links sent</h2>
          <p v-if="!sends.some((r) => r.sent)" class="text-sm text-ink-gray-6" data-testid="meet-sends-none">No invitation has been sent by WhatsApp or email yet.</p>
          <p v-else-if="templatesUsed" class="mb-2 text-sm text-ink-gray-6">Templates: {{ templatesUsed }}</p>
          <div v-if="sends.some((r) => r.sent)" class="dms-scroll overflow-x-auto rounded-8 border border-outline-gray-2">
            <table class="w-full min-w-[520px] text-sm" data-testid="meet-sends">
              <thead class="text-left text-ink-gray-6"><tr class="border-b border-outline-gray-1"><th class="px-3 py-2 font-normal">Channel</th><th class="px-3 py-2 text-right font-normal">Sent</th><th class="px-3 py-2 text-right font-normal">Delivered</th><th class="px-3 py-2 text-right font-normal">Read</th><th class="px-3 py-2 text-right font-normal">Failed</th></tr></thead>
              <tbody>
                <tr v-for="r in sends" :key="r.ch" class="border-b border-outline-gray-1 last:border-0">
                  <td class="px-3 py-2 text-ink-gray-8">{{ r.ch }}</td><td class="px-3 py-2 text-right tabular-nums">{{ r.sent }}</td><td class="px-3 py-2 text-right tabular-nums">{{ r.delivered }}</td><td class="px-3 py-2 text-right tabular-nums">{{ r.read }}</td>
                  <td class="px-3 py-2 text-right tabular-nums"><button type="button" class="enabled:text-ink-red-7 enabled:hover:underline" :disabled="!r.failed" @click="open(r.failedIds, `${r.ch} failed`)">{{ r.failed }}</button></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- Recording: the video, transcript and chat for everyone who can open the meet; Admin hides, downloads, uploads -->
      <section v-else-if="tab === 'recording'" class="space-y-3 px-5 py-4" data-testid="meet-recording">
        <p v-if="recNeed === 'missing' && admin" class="flex flex-wrap items-center gap-2 text-sm text-ink-gray-7" data-testid="recording-missing"><MeetStatusPill :text="RECORDING_MISSING" tone="failed" />{{ RECORDING_BLOCK_TEXT }}</p>
        <p v-if="recNeed === 'noshow'" class="text-sm text-ink-gray-6" data-testid="recording-noshow">{{ RECORDING_NO_SHOW }}</p>
        <UploadRecording v-if="canUpload" :meet-id="meet.meetId" compact />
        <MeetingFiles :meet-id="meet.meetId" :state="recState" :title="meet.topic" />
      </section>
    </div>
    <CancelMeetDialog v-if="meet && manage" v-model:open="cancelOpen" :meet="meet" />
    <SeriesScopeDialog v-if="meet && manage && meet.seriesId" v-model:open="scopeOpen" title="Edit recurring meet" @choose="goEdit" />
  </div>
</template>
