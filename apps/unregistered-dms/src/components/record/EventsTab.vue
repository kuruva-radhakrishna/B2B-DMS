<script setup>
// Events tab (D03 §5; EVT-001..005; Fig 11025). Recently added first by default; Event Type, Event Date and Sort to plan; no deletion.
// Editing: creator and the owner's seniors (D05 §4.6). Creating on a Pool record converts it to Prospect (POOL-012).
import MeetStatusPill from '@mh/core-ui/meet/MeetStatusPill.vue'
import { ref, computed, onMounted, watch, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, Dropdown } from 'frappe-ui'
import QuickSelect from '@/components/QuickSelect.vue'
import DateRangeFilter from '@mh/core-ui/components/DateRangeFilter.vue'
import { useDb } from '@/stores/db'
import { EVENT_COLOR } from '@/data/masters'
import { isOnboardingEvent } from '@mh/core-ui/meet/rules.js'
import { visibleUserIds, isAdmin, isLndRole } from '@/services/access'
import { timeAgo, fmtDayDate, fmtTimeShort, initials } from '@/utils/format'
import EventModal from '@/components/modals/EventModal.vue'
import UploadRecording from '@/components/meetings/UploadRecording.vue'
import { canManageEvent, eventMeetingSummary, recordingsOf, meetById, registrationsOf, bulkMeetPill, groupAttendance, bulkEventPeople, registrationOpen, recordingNeed, canUploadRecording } from '@/services/meetings'
import PersonTip from '@/components/PersonTip.vue'
import { RECORDING_MISSING, RECORDING_NO_SHOW } from '@mh/core-ui/meet/recording.js'

const props = defineProps({ client: Object, readonly: Boolean, since: Number })
const db = useDb()
// Bulk meets are cards in the same timeline as every other event (product owner, 14 Dec 2026): a separate "Bulk meets"
// block grew with every meet (20 in five years) and pushed the upcoming events down. A cancelled meet is not shown (Admin's
// Events → Bulk Meet → Cancelled only). The card says who was registered and, after the meet, who attended or why not.
const isBulk = (e) => e.type === 'Bulk Meet'
// a meet that has ended (or is running) sorts with the past, whatever its planned date says (21 Dec 2026)
const startOf = (e) => { if (!isBulk(e)) return e.start; const m = meetById(e.bulkMeetId); if (!m) return e.start; return m.status === 'ended' || m.status === 'live' ? Math.min(m.actualStart || m.start, Date.now() - 1) : m.start }
// every bulk meet is its own card, by the meet's date: upcoming ones stay near the top until the meet (21 Dec 2026)
// a cancelled meet's card stays until the client was told (Tell cancellation on the card), or the meet's time has passed (2 Jan 2027)
const toTell = (e) => (meetById(e.bulkMeetId)?.start || 0) > Date.now() && db.meetInvites.some((i) => i.meetId === e.bulkMeetId && i.clientId === e.clientId && i.state === 'active' && i.tellStatus === 'cancelled' && (!i.eventId || i.eventId === e.id))
const shownBulk = (e) => isBulk(e) && (toTell(e) || (!e.cancelled && meetById(e.bulkMeetId)?.status !== 'cancelled'))
// ROLE-004: L&D see meets only - bulk meets, 1-1 Intro / Portal Training events and events they are part of
const lndSees = (e) => !isLndRole(db.me?.role) || isBulk(e) || isOnboardingEvent(e) || e.createdBy === db.sessionUserId || (e.attendees || []).includes(db.sessionUserId)
const allEvents = computed(() => db.events.filter((e) => e.clientId === props.client.id && lndSees(e) && e.createdAt >= (props.since || 0) && !(isBulk(e) && !shownBulk(e))))

// ---------- planning (30 Dec 2026): Event Date, Event Type and Sort - the same dropdowns as the Events list page (product owner:
// six chips plus two boxes were too many)
const DAY = 86400000
const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime() }
const tba = (e) => !isBulk(e) && !!e.meeting?.tba // date to be announced: counts as upcoming, never in a week
const endOf = (e) => (isBulk(e) ? (meetById(e.bulkMeetId)?.end || startOf(e)) : e.allDay ? dayStart(e.start) + DAY - 1 : e.end || e.start)
const isUpcoming = (e) => tba(e) || (!e.cancelled && endOf(e) >= Date.now())
function weekRange(offset) { const t = dayStart(Date.now()); const mon = t - ((new Date(t).getDay() + 6) % 7) * DAY + offset * 7 * DAY; return [mon, mon + 7 * DAY] } // Monday to Sunday
const inRange = (e, [a, b]) => !tba(e) && startOf(e) >= a && startOf(e) < b
// Event Date: the B2C date filter (31 Dec 2026): a few ranges or any date / period. Upcoming and Past follow the event's end
// (a date to be announced is upcoming); a date or period, its start.
const EVENT_DATES = {
  upcoming: ['Upcoming', () => [Date.now(), Date.now() + 3650 * DAY]],
  today: ['Today', () => [dayStart(Date.now()), dayStart(Date.now()) + DAY - 1]],
  tomorrow: ['Tomorrow', () => [dayStart(Date.now()) + DAY, dayStart(Date.now()) + 2 * DAY - 1]],
  thisWeek: ['This week', () => { const [a, b] = weekRange(0); return [a, b - 1] }],
  thisMonth: ['This month', () => { const d = new Date(); return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() - 1] }],
  past: ['Past', () => [0, Date.now() - 1]],
}
const when = ref(undefined) // undefined = All time
const whenTest = (e) => { const w = when.value; if (!w) return true; if (w.range === 'upcoming') return isUpcoming(e); if (w.range === 'past') return !isUpcoming(e); return inRange(e, [w.from, w.to + 1]) }
const typeOf = (e) => (isBulk(e) ? 'Bulk Meet' : e.type)
const type = ref(undefined)
const types = computed(() => [...new Set(allEvents.value.map(typeOf))].sort())
// each type says how many it has in the chosen dates
const typeOptions = computed(() => types.value.map((v) => ({ label: `${v} (${allEvents.value.filter((e) => typeOf(e) === v && whenTest(e)).length})`, value: v })))
// 31 Dec 2026, product owner: two sorts, Created Date and Event Date; the arrow turns the order around, as in the lists
// (components/list/SortPanel). Default: Created Date, latest first.
const SORTS = [{ label: 'Created Date', value: 'created' }, { label: 'Event Date', value: 'date' }]
const sortBy = ref('created')
const sortDir = ref('desc')
const sortItems = computed(() => SORTS.map((o) => ({ label: o.label, icon: o.value === sortBy.value ? 'lucide-check' : undefined, onClick: () => (sortBy.value = o.value) })))
const list = computed(() => {
  const out = allEvents.value.filter((e) => (!type.value || typeOf(e) === type.value) && whenTest(e))
  const at = (e) => (tba(e) ? Number.MAX_SAFE_INTEGER : startOf(e)) // no date yet: after every dated event
  const made = (e) => e.createdAt || 0
  const up = sortBy.value === 'date' ? (a, b) => at(a) - at(b) || made(a) - made(b) : (a, b) => made(a) - made(b) || at(a) - at(b)
  return out.sort(sortDir.value === 'asc' ? up : (a, b) => up(b, a))
})
const filtered = computed(() => !!when.value || !!type.value)
function clearFilters() { when.value = undefined; type.value = undefined }
// the next event, for the line under the heading
const nextUp = computed(() => allEvents.value.filter((e) => isUpcoming(e) && !tba(e)).sort((a, b) => startOf(a) - startOf(b))[0] || null)
const upcomingCount = computed(() => allEvents.value.filter(isUpcoming).length)
/** "Today" / "Tomorrow" / "in 3 days" / "Yesterday" / "5 days ago" - by calendar day. */
function relDay(e) {
  if (tba(e)) return ''
  const n = Math.round((dayStart(startOf(e)) - dayStart(Date.now())) / DAY)
  if (n === 0) return isUpcoming(e) ? 'Today' : 'Earlier today'
  if (n === 1) return 'Tomorrow'
  if (n === -1) return 'Yesterday'
  return n > 0 ? `in ${n} days` : `${-n} days ago`
}
/** How long the event lasts: "20 min", "1 h 30 min", "All day". */
function duration(e) {
  if (tba(e)) return ''
  if (!isBulk(e) && e.allDay) return 'All day'
  const min = Math.round((endOf(e) - startOf(e)) / 60000)
  if (!(min > 0)) return ''
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
}
const ATT = { present: { text: 'Attended' }, absent: { text: 'Absent' }, to_mark: { text: 'Not known yet' } }
/** A bulk meet card: the meet, its status, and one line per registered person (after the meet: attended or the reason). */
function bulkOf(e) {
  const m = meetById(e.bulkMeetId); const ended = m?.status === 'ended'
  const people = ended ? groupAttendance(e.bulkMeetId, e.clientId) : registrationsOf(e.bulkMeetId, e.clientId).filter((i) => i.state === 'active').map((i) => ({ id: i.id, name: i.personName }))
  const came = people.filter((x) => x.state === 'present').length
  // the card is there because the family is interested: no words for that (14 Dec 2026); before anyone registers, only the date
  const summary = !people.length ? '' : ended ? `${came} of ${people.length} attended` : `${people.length} registered`
  const lines = people.map((x) => {
    const detail = !ended ? '' : x.state === 'present' ? (x.minutes != null ? `${x.minutes} min` : '') : x.reason || (x.state === 'absent' ? 'No reason given' : '')
    return { id: x.id, name: x.name, state: x.state, tip: [x.name, ended ? ATT[x.state]?.text : 'Registered', detail].filter(Boolean).join(' · ') }
  })
  // "Absent: Yash Trivedi (Travelling)" - the one thing the IS acts on, readable without hovering
  const away = ended ? people.filter((x) => x.state === 'absent') : []
  const reasons = away.length ? `Absent: ${away.map((x) => (x.reason ? `${x.name} (${x.reason})` : x.name)).join(', ')}` : ''
  // the next step, said on the card (21 Dec 2026: "I marked them interested, now how do I register them?")
  const toRegister = !props.readonly && registrationOpen(m) ? bulkEventPeople(e).filter((r) => !r.noInvites && r.invite?.state !== 'active').length : 0
  return { m, pill: bulkMeetPill(m), summary, lines, reasons, ended, toRegister }
}
function openBulk(e) { if (props.readonly) return; editView.value = false; editEvent.value = e; editOpen.value = true }
const openCard = (e) => (isBulk(e) ? openBulk(e) : open(e))
const createOpen = ref(false)
const editEvent = ref(null); const editOpen = ref(false)
const canEdit = (e) => !props.readonly && (e.createdBy === db.sessionUserId || isAdmin() || (visibleUserIds().includes(props.client.assignedTo) && db.sessionUserId !== props.client.assignedTo) || (!!e.meeting && (canManageEvent(e) || (e.attendees || []).includes(db.sessionUserId))))
// everyone who sees the card can open it; those who can't change it see it read-only (21 Dec 2026: a click never does nothing)
const editView = ref(false)
function open(e) { if (props.readonly) return; editView.value = !canEdit(e); editEvent.value = e; editOpen.value = true }
// opened from a notification or a next step: ?event=<id> (and &upload=1), or ?new=1 for a new event (docs/MEETINGS_V3_REPORT.md)
const route = useRoute(); const router = useRouter()
const flash = ref('')
async function focusCard(id) {
  flash.value = id; await nextTick()
  document.querySelector(`[data-event-id="${id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  setTimeout(() => { if (flash.value === id) flash.value = '' }, 2500)
}
function fromQuery() {
  const q = route.query
  if (q.focus) focusCard(String(q.focus))
  if (q.event) { const e = db.events.find((x) => x.id === q.event && x.clientId === props.client.id); if (e) openCard(e) }
  if (q.new === '1' && !props.readonly) createOpen.value = true
  if (q.event || q.new || q.focus) { const { event, upload, new: n, focus, ...rest } = q; router.replace({ query: rest }) }
}
onMounted(fromQuery)
watch(() => [route.query.event, route.query.new, route.query.focus], () => { if (route.query.event || route.query.new || route.query.focus) fromQuery() })
const border = { blue: 'border-l-[#3b82f6]', violet: 'border-l-[#8b5cf6]', green: 'border-l-[#22c55e]', orange: 'border-l-[#f97316]', gray: 'border-l-[#9ca3af]', teal: 'border-l-[#14b8a6]', pink: 'border-l-[#ec4899]', cyan: 'border-l-[#06b6d4]' }
const dot = { blue: 'bg-surface-blue-7', violet: 'bg-surface-violet-7', green: 'bg-surface-green-7', orange: 'bg-surface-orange-7', gray: 'bg-surface-gray-7', teal: 'bg-surface-teal-7', pink: 'bg-surface-pink-7', cyan: 'bg-surface-cyan-7' }
const uname = (id) => db.userById(id)?.name || ''
/** The meeting line on a card (docs/MEETINGS_V3_REPORT.md): kind · attendance, and the recording's length. */
function meetLine(e) {
  const m = eventMeetingSummary(e); if (!m.meeting) return null
  const rec = recordingsOf({ eventId: e.id })[0]
  return { text: [m.meeting, m.attendance && m.attendance !== '—' ? m.attendance : '', recordingNeed(e) === 'noshow' ? RECORDING_NO_SHOW : ''].filter(Boolean).join(' · '), rec: rec ? (rec.duration ? `${Math.max(1, Math.round(rec.duration / 60))} min` : 'recording') : '' }
}
</script>
<template>
  <div class="p-5">
    <div class="mb-4 flex items-center justify-between">
      <h3 class="text-lg font-semibold text-ink-gray-9">Events</h3>
      <Button v-if="!readonly && !['Junk', 'Registered'].includes(client.stage)" variant="solid" icon-left="lucide-plus" label="Schedule an Event" @click="createOpen = true" />
    </div>
    <p v-if="client.stage === 'Pool' && !readonly" class="mb-4 rounded-4 bg-surface-blue-1 px-3 py-2 text-sm text-ink-blue-7">An event on a Pool record makes the client a Prospect of the RM who has it in the batch.</p>
    <!-- planning: what is coming, then When / Type / Order (30 Dec 2026) -->
    <template v-if="allEvents.length">
      <p class="-mt-2 mb-3 text-sm text-ink-gray-6" data-testid="events-summary">
        <template v-if="upcomingCount">{{ upcomingCount }} upcoming<template v-if="nextUp"> · next: <span class="font-medium text-ink-gray-8">{{ relDay(nextUp) }}, {{ fmtTimeShort(startOf(nextUp)) }}</span> – {{ isBulk(nextUp) ? (meetById(nextUp.bulkMeetId)?.topic || nextUp.title) : nextUp.title }}</template></template>
        <template v-else>Nothing upcoming. Schedule the next step.</template>
      </p>
      <div class="mb-4 flex flex-wrap items-center gap-2" data-testid="events-toolbar">
        <QuickSelect v-if="types.length > 1" v-model="type" label="Event Type" :options="typeOptions" data-testid="events-type" />
        <DateRangeFilter v-model="when" label="Event Date" :presets="EVENT_DATES" future data-testid="events-when" />
        <span v-if="filtered" class="text-sm text-ink-gray-5" data-testid="events-showing">{{ list.length }} of {{ allEvents.length }}</span>
        <Button v-if="filtered" variant="ghost" size="sm" label="Clear" class="!text-ink-gray-5" data-testid="events-clear" @click="clearFilters" />
        <div class="ml-auto flex items-center" data-testid="events-order">
          <Button class="rounded-r-none border-r border-outline-gray-2" :icon="sortDir === 'desc' ? 'lucide-arrow-up-z-a' : 'lucide-arrow-down-a-z'" :aria-label="sortDir === 'desc' ? 'Descending' : 'Ascending'" :title="sortDir === 'desc' ? 'Latest first' : 'Earliest first'" data-testid="events-order-dir" @click="sortDir = sortDir === 'desc' ? 'asc' : 'desc'" />
          <Dropdown :options="sortItems" align="end"><Button class="shrink-0 rounded-l-none" :label="SORTS.find((o) => o.value === sortBy).label" icon-right="lucide-chevron-down" data-testid="events-order-by" /></Dropdown>
        </div>
      </div>
    </template>
    <div v-if="!allEvents.length" class="flex flex-col items-center gap-2 py-16 text-center">
      <div class="rounded-full bg-surface-gray-2 p-3 text-ink-gray-5"><span class="lucide-calendar size-6" /></div>
      <p class="text-base text-ink-gray-7">No events scheduled</p>
    </div>
    <div v-else-if="!list.length" class="flex flex-col items-center gap-2 py-12 text-center" data-testid="events-none-match">
      <p class="text-base text-ink-gray-7">No {{ type ? type + ' ' : '' }}events {{ !when ? '' : { upcoming: 'coming up', past: 'in the past' }[when.range] || `for ${when.label}` }}</p>
      <Button v-if="filtered" variant="ghost" label="Show all events" @click="clearFilters" />
    </div>
    <ol v-else class="relative space-y-5 before:absolute before:bottom-0 before:left-[15px] before:top-2 before:border-l before:border-outline-gray-2">
      <li v-for="e in list" :key="e.id" class="relative flex gap-3 rounded-8 transition-shadow duration-500" :class="flash === e.id ? 'ring-2 ring-outline-blue-2 ring-offset-4' : ''" :data-event-id="e.id">
        <span class="z-10 flex size-8 shrink-0 items-center justify-center rounded-full border bg-surface-base"><span class="lucide-calendar size-3.5 text-ink-gray-6" /></span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between pt-1.5 text-base">
            <p class="text-ink-gray-6"><span class="font-medium text-ink-gray-8">{{ uname(e.createdBy).split(' ')[0] }}</span> {{ isBulk(e) ? 'added the record to a bulk meet' : 'has created an event' }}</p>
            <span class="text-sm text-ink-gray-5">{{ timeAgo(e.createdAt) }}</span>
          </div>
          <!-- a bulk meet: the meet, its status and each registered person -->
          <button v-if="isBulk(e)" class="mt-2 w-full rounded-6 border border-l-4 p-3 text-left" :class="[border.teal, readonly ? 'cursor-default' : 'hover:bg-surface-gray-1']" :data-testid="`record-bulk-${e.id}`" @click="openCard(e)">
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 text-sm text-ink-gray-6"><span class="size-2 rounded-full" :class="dot.teal" />Bulk Meet</div>
                <div class="mt-1 text-base font-medium text-ink-gray-9">{{ bulkOf(e).m?.topic || e.title }}</div>
                <div class="mt-0.5 text-sm text-ink-gray-6">{{ fmtTimeShort(startOf(e)) }} · {{ fmtDayDate(startOf(e)) }}<template v-if="duration(e)"> · {{ duration(e) }}</template><template v-if="bulkOf(e).summary"> · {{ bulkOf(e).summary }}</template><span v-if="relDay(e)" class="ml-1.5 rounded-4 px-1.5 py-px text-xs" :class="isUpcoming(e) ? 'bg-surface-blue-1 text-ink-blue-7' : 'bg-surface-gray-2 text-ink-gray-6'" data-testid="event-rel">{{ relDay(e) }}</span></div>
                <!-- the registered people as the Client initials of every event card, in the same gray (product owner, 14 Dec 2026: the
                     Frappe CRM look); attendance is in the tooltip, and who was absent and why in one line below -->
                <div v-if="bulkOf(e).lines.length" class="mt-2 flex items-center gap-1 text-xs text-ink-gray-5" data-testid="record-bulk-people">Client
                  <PersonTip v-for="x in bulkOf(e).lines" :key="x.id" :name="x.name" :text="x.tip"><span class="flex size-6 items-center justify-center rounded-full bg-surface-gray-3 text-2xs text-ink-gray-7" :data-state="x.state" :aria-label="x.tip">{{ initials(x.name) }}</span></PersonTip>
                </div>
                <div v-if="bulkOf(e).reasons" class="mt-1 truncate text-sm text-ink-gray-6" data-testid="record-bulk-reasons">{{ bulkOf(e).reasons }}</div>
                <!-- not everyone registered yet: the next step, right on the card (the whole card opens it) -->
                <div v-if="bulkOf(e).toRegister" class="mt-2 flex flex-wrap items-center gap-2 text-sm" data-testid="record-bulk-next">
                  <span class="text-ink-amber-8">{{ bulkOf(e).lines.length ? `${bulkOf(e).toRegister} not registered yet` : 'Nobody registered yet' }}</span>
                  <span class="inline-flex h-7 items-center gap-1 rounded-4 bg-surface-gray-7 px-2 text-white"><span class="lucide-user-check size-3.5" aria-hidden="true" />Register</span>
                </div>
              </div>
              <div class="flex shrink-0 flex-col items-end gap-1">
                <MeetStatusPill :text="bulkOf(e).pill.text" :tone="bulkOf(e).pill.tone" data-testid="record-bulk-pill" />
                <MeetStatusPill v-if="recordingNeed(e) === 'missing'" :text="RECORDING_MISSING" tone="failed" data-testid="recording-missing-pill" />
              </div>
            </div>
          </button>
          <div v-else class="mt-2 w-full rounded-6 border border-l-4 p-3 text-left" :class="[border[EVENT_COLOR[e.type]], readonly ? 'cursor-default' : 'cursor-pointer hover:bg-surface-gray-1']" :role="readonly ? null : 'button'" :tabindex="readonly ? null : 0" :data-testid="`event-card-${e.id}`" @click="open(e)" @keydown.enter.self="open(e)">
            <div class="flex items-start justify-between gap-3">
              <div>
                <div class="flex items-center gap-1.5 text-sm text-ink-gray-6"><span class="size-2 rounded-full" :class="dot[EVENT_COLOR[e.type]]" />{{ e.type }}</div>
                <div class="mt-1 text-base font-medium text-ink-gray-9">{{ e.title }}</div>
                <div class="mt-0.5 text-sm text-ink-gray-6">{{ e.meeting?.tba ? 'Date to be announced' : e.allDay ? 'All Day' : `${fmtTimeShort(e.start)} – ${fmtTimeShort(e.end)}` }}<template v-if="!e.meeting?.tba"> · {{ fmtDayDate(e.start) }}</template><template v-if="duration(e) && !e.allDay"> · {{ duration(e) }}</template><span v-if="e.cancelled && !meetLine(e)" class="ml-1.5 rounded-4 bg-surface-red-1 px-1.5 py-px text-xs text-ink-red-7" :title="e.closedReason" data-testid="event-cancelled">Cancelled</span><span v-else-if="!e.cancelled && relDay(e)" class="ml-1.5 rounded-4 px-1.5 py-px text-xs" :class="isUpcoming(e) ? 'bg-surface-blue-1 text-ink-blue-7' : 'bg-surface-gray-2 text-ink-gray-6'" data-testid="event-rel">{{ relDay(e) }}</span></div>
                <div v-if="meetLine(e)" class="mt-1 flex items-center gap-1.5 text-sm text-ink-gray-7" data-testid="event-meeting-line"><span v-if="e.cancelled" class="text-ink-red-7">Cancelled · </span>{{ meetLine(e).text }}<template v-if="meetLine(e).rec"><span class="lucide-audio-lines size-3.5 text-ink-gray-6" aria-label="Recording" /><span class="tabular-nums">{{ meetLine(e).rec }}</span></template></div>
                <!-- recording missing: Upload opens the file picker right on the card, no event window (product owner, 31 Dec 2026) -->
                <div v-if="recordingNeed(e) === 'missing'" class="mt-1 flex flex-wrap items-center gap-2">
                  <MeetStatusPill :text="RECORDING_MISSING" tone="failed" data-testid="recording-missing-pill" />
                  <span v-if="canUploadRecording(e)" @click.stop @keydown.stop><UploadRecording :event="e" compact :hint="false" button-testid="card-upload" /></span>
                </div>
                <div v-if="e.clientNames?.length" class="mt-2 flex items-center gap-1 text-xs text-ink-gray-5">Client
                  <PersonTip v-for="n in e.clientNames" :key="n" :name="n"><span class="flex size-6 items-center justify-center rounded-full bg-surface-gray-3 text-2xs text-ink-gray-7">{{ initials(n) }}</span></PersonTip>
                </div>
              </div>
              <div class="flex -space-x-1.5">
                <PersonTip v-for="a in e.attendees" :key="a" :user-id="a"><span class="flex size-6 items-center justify-center rounded-full border border-white text-2xs" :class="a === e.createdBy ? 'bg-surface-gray-8 text-white' : 'bg-surface-gray-3 text-ink-gray-7'">{{ initials(uname(a)) }}</span></PersonTip>
              </div>
            </div>
          </div>
        </div>
      </li>
    </ol>
    <EventModal v-model:open="createOpen" :client-id="client.id" />
    <EventModal v-model:open="editOpen" :client-id="client.id" :event="editEvent" :view-only="editView" :title="editView ? 'Event details' : 'Update Event'" submit-label="Update" />
  </div>
</template>
