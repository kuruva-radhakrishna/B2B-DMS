<script setup>
// The People tab of a bulk meet (Events → Bulk Meet → the meet) (product owner, 28 Dec 2026: bulk meets live in Events, Defaults included).
// Before the meet "Registrations", while it runs "Live" (the live board), after it "Attendance". One row per PERSON (product
// owner, 14 Dec 2026: people, not families), each as a client of their own (name, client ID, stage). A one-line summary, quick
// filters with counts, one next step per row, the owner for TL and above. Reminder notifications and the meet's numbers open
// it already filtered (?tab=people&filter=…, &ids=…). Rows: services/meetings.js (bulkViewPeopleBefore, bulkViewPeople).
import { stageLabel } from '@/utils/labels'
import { computed, onBeforeUnmount, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import LiveMeetBoard from './LiveMeetBoard.vue'
import { useDb } from '@/stores/db'
import { isSupervisor, isAdmin } from '@/services/access'
import { bulkViewRows, bulkViewPeople, bulkViewPeopleBefore, meetById, attendanceState, pullMeet } from '@/services/meetings'
import { dayMonth } from '@mh/core-ui/meet/bulk.js'
import MeetStatusPill from '@mh/core-ui/meet/MeetStatusPill.vue'
import { relativeTime } from '@mh/core-ui/meet/time.js'
import { liveSegments, liveTrail } from '@mh/core-ui/meet/live.js'
import { clock12 } from '@mh/core-ui/meet/bulk.js'
import { Tooltip } from 'frappe-ui'

const props = defineProps({ meetId: { type: String, required: true } })
const route = useRoute(); const router = useRouter()
const meetId = computed(() => props.meetId)
const meet = computed(() => meetById(meetId.value))
const ended = computed(() => meet.value?.status === 'ended')
// while the meet runs, the live board replaces the list (product owner, 9 Dec 2026)
const isLive = computed(() => meet.value?.status === 'live')
const meetOptions = computed(() => meets.value.list.map((m) => ({ label: `${m.topic} · ${dayMonth(m.start)}${m.status === 'cancelled' ? ' · cancelled' : m.status === 'ended' ? ' · ended' : ''}`, value: m.meetId })))
// links made before 14 Dec (family filters) still land on the matching people filter
const ALIAS = { attended: 'present', not_attended: 'absent' }
const filter = computed({ get: () => { const k = ALIAS[route.query.filter] || route.query.filter; return chips.value.some((f) => f.key === k) ? k : '' }, set: (v) => router.replace({ query: { ...route.query, filter: v || undefined } }) })
const allRows = computed(() => (meetId.value ? bulkViewRows(meetId.value) : []))
// TL and above: the person picker (owners in scope), searchable by name or employee ID and grouped by team
const db = useDb()
const sup = computed(() => isSupervisor())
const empId = (id) => db.userById(id)?.mhf_id || '' // the owner's employee ID, under the name (product owner, 14 Dec 2026)
const withId = (x) => (empId(x.owner) ? `${x.ownerName} (${empId(x.owner)})` : x.ownerName)
const owners = computed(() => [...new Map(allRows.value.filter((r) => r.owner).map((r) => [r.owner, r.ownerName])).entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)))
// the person picker is in the meet page's tab bar (30 Dec 2026), shared with Overview: ?owner=
const owner = computed(() => (sup.value ? String(route.query.owner || '') : ''))
// exactly these people (invitation ids) or whole families (event ids), from a number on the dashboard or the meet page (V3 §9.2, §10)
const silentIds = computed(() => (route.query.ids ? new Set(String(route.query.ids).split(',')) : null))
const clearSilent = () => router.replace({ query: { ...route.query, ids: undefined, from: undefined } })
const scoped = computed(() => allRows.value.filter((r) => !owner.value || r.owner === owner.value))

// ---- one row per person: before the meet where their registration and link are; after it, attended or absent and why
const BEFORE_FILTERS = [
  // everyone with a step still to do: the "N to call" on the Events → Bulk Meet list
  { key: 'needs_call', label: 'Needs a call', test: (x) => !!x.next },
  { key: 'not_registered', label: 'Not registered', test: (x) => x.state === 'not_registered' },
  { key: 'not_sent', label: 'Registered – link not sent', test: (x) => x.state === 'not_sent' },
  { key: 'sent', label: 'Link sent', test: (x) => x.state === 'sent' },
  { key: 'failed', label: 'Failed', test: (x) => x.state === 'reg_failed' || x.state === 'send_failed' },
  // the meet's call queue (B2B_07 §8): a person who asked to be called back, and one who said "Not interested in this meet" (they leave the to-do counts)
  { key: 'callback_due', label: 'Call back due', test: (x) => x.callbackDue },
  { key: 'not_interested', label: 'Not interested', test: (x) => x.state === 'not_interested' },
]
const AFTER_FILTERS = [
  { key: 'present', label: 'Attended', test: (x) => x.state === 'present' },
  { key: 'absent', label: 'Absent', test: (x) => x.state === 'absent' },
  { key: 'no_reason', label: 'No reason given', test: (x) => x.state === 'absent' && !x.reason },
]
const chips = computed(() => (ended.value ? AFTER_FILTERS : BEFORE_FILTERS))
const allPeople = computed(() => {
  if (!meetId.value || isLive.value) return []
  const list = ended.value ? bulkViewPeople(meetId.value, scoped.value) : bulkViewPeopleBefore(meetId.value, scoped.value)
  return silentIds.value ? list.filter((x) => silentIds.value.has(x.eventId) || (x.inviteId && silentIds.value.has(x.inviteId))) : list
})
const counts = computed(() => Object.fromEntries(chips.value.map((f) => [f.key, allPeople.value.filter(f.test).length])))
// one row of filters that is also the summary: Registered/Interested · Attended (share) · Absent · …
const allCount = computed(() => (ended.value ? allPeople.value.length : allPeople.value.filter((x) => x.state !== 'not_interested').length))
const chipNote = (f) => (f.key === 'present' && allCount.value ? `${Math.round((counts.value.present * 100) / allCount.value)}%` : '')
const people = computed(() => { const f = chips.value.find((x) => x.key === filter.value); return f ? allPeople.value.filter(f.test) : allPeople.value })
const summary = computed(() => {
  const n = ended.value ? allPeople.value.length : allPeople.value.filter((x) => x.state !== 'not_interested').length; const k = (st) => allPeople.value.filter((x) => x.state === st).length
  if (ended.value) { const a = k('present'); return { n, a, absent: k('absent'), pct: n ? Math.round((a * 100) / n) : 0 } }
  const reg = allPeople.value.filter((x) => ['not_sent', 'sent', 'send_failed'].includes(x.state)).length
  return { n, reg, sent: k('sent'), notReg: k('not_registered'), failed: counts.value.failed }
})
// the pill per person (MeetStatusPill, V4 §7.2: the same colours on every meeting screen)
const BADGE = {
  present: ['Attended', 'attended'], absent: ['Absent', 'muted'], to_mark: ['Not known yet', 'muted'],
  not_interested: ['Not interested', 'muted'], not_registered: ['Not registered', 'muted'], registering: ['Registering…', 'processing'], reg_failed: ['Failed', 'failed'],
  not_sent: ['Registered', 'registered'], sent: ['Registered', 'registered'], send_failed: ['Registered', 'registered'],
}
// after the meet, Zoom prepares the list in about 2 minutes (V4 §3.1): say so, and read it again until it is there
const attState = computed(() => (ended.value && meet.value ? attendanceState(meet.value.meetId) : 'none'))
let poll = null
watch(attState, (st) => { clearInterval(poll); poll = null; if (st === 'preparing') { pullMeet(meetId.value); poll = setInterval(() => pullMeet(meetId.value), 10000) } }, { immediate: true })
onBeforeUnmount(() => clearInterval(poll))
const preparing = (x) => attState.value === 'preparing' && x.state === 'to_mark'
// a link already sent can be sent again (30 Dec 2026), before the meet; it opens the person's Bulk Meet card like the other steps
const canResend = (x) => !ended.value && x.state === 'sent'
const NEXT_ICON = { 'Call back': 'lucide-phone-call', Register: 'lucide-user-check', 'Send link': 'lucide-send', 'Send again': 'lucide-send', Retry: 'lucide-rotate-cw' }
const regDetail = (x) => (x.state === 'reg_failed' ? x.failMessage : ['not_sent', 'sent', 'send_failed'].includes(x.state) ? 'Personal link' : x.state === 'not_registered' && !x.registrationOpen ? 'Registration closed' : '')
// "Last response": what the person said on the last call about this meet, with the call-back time
const responseText = (x) => (x.response ? `${x.response}${x.callbackAt ? ` · ${dayMonth(x.callbackAt)}, ${new Date(x.callbackAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}` : ''}` : '')
const linkText = (x) => (x.state === 'sent' ? `Sent${x.sent?.status && x.sent.status !== 'Sent' ? ` · ${x.sent.status}` : ''}` : x.state === 'send_failed' ? 'Failed' : x.state === 'not_sent' ? 'Not sent' : '')
const attDetail = (x) => (x.state === 'present' ? [x.minutes != null ? `${x.minutes} min` : '', x.late ? 'joined late' : '', x.leftEarly ? 'left early' : '', x.rejoins ? `rejoined ${x.rejoins === 1 ? 'once' : `${x.rejoins} times`}` : ''].filter(Boolean).join(' · ') : '')
// after the meet: the same bar as the live board, from the meet's start to its end - which part of the meet they were in
const barOf = (x) => (meet.value?.actualStart && meet.value?.actualEnd ? liveSegments(x.sessions, meet.value.actualStart, meet.value.actualEnd).map((g) => ({ ...g, open: false })) : [])
const trailOf = (x) => liveTrail(x.sessions, meet.value?.actualEnd || Date.now(), (t) => clock12(t))
const callsText = (x) => (x.calls ? `${x.calls} call${x.calls === 1 ? '' : 's'} · ${x.connectedCalls} connected` : '')
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
// a row (or its next step) opens the person's Bulk Meet event on the record, where registering and sending happen
// a row opens the record at the family's Bulk Meet card (scrolled to and highlighted); the next-step button opens the card
// itself to register or send (21 Dec 2026)
const openPerson = (x) => router.push({ path: `/record/${x.clientId}`, query: { tab: 'events', focus: x.eventId } })
const openStep = (x) => router.push({ path: `/record/${x.clientId}`, query: { tab: 'events', focus: x.eventId, event: x.eventId } })
const emptyText = computed(() => (filter.value ? 'Nobody matches this filter.' : ended.value ? 'Nobody was registered for this meet.' : 'No interested clients yet. To add one, open the client\'s Events tab, press Schedule an Event and choose the type Bulk Meet.'))
</script>
<template>
  <div class="flex min-h-0 flex-1 flex-col pt-3" data-testid="bulk-view">
    <div v-if="meet && !isLive" class="flex flex-wrap items-center gap-1.5 px-5 pb-3" role="group" aria-label="Quick filters" data-testid="bulk-summary">
      <button type="button" class="rounded-full border px-2.5 py-0.5 text-sm" :class="!filter ? 'border-outline-gray-5 bg-surface-gray-3 text-ink-gray-9' : 'border-outline-gray-2 text-ink-gray-7 hover:bg-surface-gray-1'" :aria-pressed="!filter" data-testid="bulk-filter-all" @click="filter = ''">{{ ended ? 'Registered' : 'Interested' }} <b class="ml-0.5 font-semibold tabular-nums">{{ allCount }}</b></button>
      <button v-for="f in chips.filter((c) => counts[c.key] || filter === c.key)" :key="f.key" type="button" class="rounded-full border px-2.5 py-0.5 text-sm disabled:opacity-60" :class="filter === f.key ? 'border-outline-gray-5 bg-surface-gray-3 text-ink-gray-9' : 'border-outline-gray-2 text-ink-gray-7 hover:bg-surface-gray-1'"
        :disabled="!counts[f.key] && filter !== f.key" :aria-pressed="filter === f.key" :data-testid="`bulk-filter-${f.key}`" @click="filter = filter === f.key ? '' : f.key">{{ f.label }} <b class="ml-0.5 font-semibold tabular-nums" :class="f.key === 'present' && counts[f.key] ? 'text-ink-green-7' : ''">{{ counts[f.key] }}</b><span v-if="chipNote(f)" class="ml-1 text-ink-gray-5">{{ chipNote(f) }}</span></button>
    </div>
    <p v-if="attState === 'preparing'" class="mx-5 mb-2.5 flex items-center gap-2 rounded-6 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-7" role="status" data-testid="bulk-view-preparing">
      <span class="lucide-loader-circle size-4 animate-spin text-ink-gray-5" aria-hidden="true" />Preparing attendance… (usually 2 minutes)
    </p>
    <p v-else-if="attState === 'error'" class="mx-5 mb-2.5 flex items-center gap-2 rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7" role="alert">
      <span class="min-w-0 flex-1">The attendance could not be read. Try again in a minute.</span><Button size="sm" label="Retry" @click="pullMeet(meetId)" />
    </p>
    <div v-if="silentIds && !isLive" class="px-5 pb-2.5" data-testid="silent-filter"><div class="flex items-center gap-2 rounded-4 bg-surface-gray-2 px-3 py-1.5 text-sm text-ink-gray-8">
      <span class="min-w-0 truncate">Showing {{ plural(allPeople.length, 'person', 'people') }}<template v-if="route.query.from">: <b class="font-medium">{{ route.query.from }}</b></template></span>
      <button type="button" class="ml-auto shrink-0 font-medium underline" data-testid="bulk-silent-clear" @click="clearSilent">Remove filter</button>
    </div></div>
    <LiveMeetBoard v-if="isLive" :key="meet.meetId" :meet="meet" :owner="owner" />
    <template v-else-if="meet">
      <!-- phone: one card per person -->
      <ul class="divide-y divide-outline-gray-1 border-t border-outline-gray-1 sm:hidden" data-testid="bulk-people-cards">
        <li v-for="x in people" :key="x.key" class="px-4 py-3" @click="openPerson(x)">
          <div class="flex items-start gap-2">
            <div class="min-w-0 flex-1"><div class="truncate text-base text-ink-gray-9">{{ x.name }}</div><div class="truncate text-xs tabular-nums text-ink-gray-5">{{ x.clientId }} · {{ stageLabel(x.stage) }}<template v-if="sup"> · {{ withId(x) }}</template></div></div>
            <span v-if="preparing(x)" class="shrink-0 text-xs text-ink-gray-5">Preparing…</span><MeetStatusPill v-else class="shrink-0" :text="BADGE[x.state][0]" :tone="BADGE[x.state][1]" />
          </div>
          <template v-if="ended">
            <div v-if="attDetail(x)" class="mt-1 flex items-center gap-2 text-sm text-ink-gray-6"><span v-if="x.sessions?.length" class="relative block h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-surface-gray-3" :aria-label="trailOf(x)"><span v-for="(g, i) in barOf(x)" :key="i" class="absolute inset-y-0 rounded-full bg-surface-green-5" :style="{ left: `${g.left}%`, width: `${g.width}%` }" /></span>{{ attDetail(x) }}</div>
            <div v-if="x.state !== 'present'" class="mt-1 text-sm" :class="x.reason ? 'text-ink-gray-8' : 'text-ink-gray-5'">{{ x.reason ? `Reason: ${x.reason}` : 'No reason given' }}</div>
          </template>
          <div v-else class="mt-1 flex items-center gap-2 text-sm text-ink-gray-6">
            <span class="min-w-0 flex-1 truncate">{{ [regDetail(x), linkText(x) && `Link ${linkText(x).toLowerCase()}`, responseText(x) && `Last response: ${responseText(x)}`].filter(Boolean).join(' · ') }}</span>
            <Button v-if="x.next" size="sm" :icon-left="NEXT_ICON[x.next.label]" :label="x.next.label" @click.stop="openStep(x)" /><Button v-else-if="canResend(x)" size="sm" variant="ghost" icon-left="lucide-send" label="Send again" @click.stop="openStep(x)" />
          </div>
        </li>
        <li v-if="!people.length" class="px-4 py-8 text-center text-sm text-ink-gray-6">{{ emptyText }}</li>
      </ul>
      <div class="dms-scroll hidden min-h-0 flex-1 overflow-auto border-t border-outline-gray-1 sm:block">
        <table class="w-full min-w-[760px] text-sm" data-testid="bulk-people-table">
          <thead v-if="people.length" class="sticky top-0 z-[1] bg-surface-base text-left text-sm text-ink-gray-6">
            <tr v-if="ended" class="border-b border-outline-gray-1">
              <th class="px-5 py-2 font-normal">Client</th><th class="px-3 py-2 font-normal">Stage</th><th class="px-3 py-2 font-normal">Attendance</th>
              <th class="px-3 py-2 font-normal">Reason</th><th class="px-3 py-2 font-normal">Calls during the meet</th><th v-if="sup" class="w-40 px-3 py-2 font-normal">Assigned to</th>
            </tr>
            <tr v-else class="border-b border-outline-gray-1">
              <th class="px-5 py-2 font-normal">Client</th><th class="px-3 py-2 font-normal">Stage</th><th class="px-3 py-2 font-normal">Registration</th>
              <th class="px-3 py-2 font-normal">Link</th><th class="px-3 py-2 font-normal">Last response</th><th class="px-3 py-2 font-normal">Next step</th><th v-if="sup" class="w-40 px-3 py-2 font-normal">Assigned to</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="x in people" :key="x.key" class="cursor-pointer border-b border-outline-gray-1 hover:bg-surface-gray-1" :data-testid="`bulk-person-${x.inviteId || x.key}`" :data-state="x.state" :data-client="x.clientId" @click="openPerson(x)">
              <!-- each person as a client of their own: name and client ID, not how they relate to the primary -->
              <td class="max-w-[16rem] px-5 py-2"><span class="block truncate text-ink-gray-9" :title="x.name">{{ x.name }}</span><span class="block truncate text-xs tabular-nums text-ink-gray-5">{{ x.clientId }}</span></td>
              <td class="whitespace-nowrap px-3 py-2 text-ink-gray-7" data-testid="bulk-person-stage">{{ stageLabel(x.stage) }}</td>
              <template v-if="ended">
                <td class="max-w-[18rem] px-3 py-2"><span class="flex min-w-0 items-center gap-2"><span v-if="preparing(x)" class="text-ink-gray-5" data-testid="bulk-person-att">Preparing…</span><MeetStatusPill v-else :text="BADGE[x.state][0]" :tone="BADGE[x.state][1]" data-testid="bulk-person-att" />
                  <Tooltip v-if="x.state === 'present' && x.sessions?.length" :text="trailOf(x)"><span class="relative block h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-surface-gray-3" role="img" :aria-label="trailOf(x)" data-testid="bulk-person-bar"><span v-for="(g, i) in barOf(x)" :key="i" class="absolute inset-y-0 rounded-full bg-surface-green-5" :style="{ left: `${g.left}%`, width: `${g.width}%` }" /></span></Tooltip>
                  <span v-if="attDetail(x)" class="min-w-0 truncate text-ink-gray-6" :title="attDetail(x)">{{ attDetail(x) }}</span></span></td>
                <td class="max-w-[14rem] px-3 py-2" data-testid="bulk-person-reason"><span v-if="x.state === 'present'" class="text-ink-gray-4">–</span><span v-else-if="x.reason" class="block truncate text-ink-gray-8" :title="x.reason">{{ x.reason }}</span><span v-else class="text-ink-gray-5">No reason given</span></td>
                <td class="max-w-[16rem] px-3 py-2 text-ink-gray-7"><template v-if="x.calls"><span class="block truncate">{{ callsText(x) }}</span><span class="block truncate text-xs text-ink-gray-5">Last by {{ x.lastCall.by }}<template v-if="empId(x.lastCall.byId)"> ({{ empId(x.lastCall.byId) }})</template></span></template><span v-else class="text-ink-gray-4">–</span></td>
              </template>
              <template v-else>
                <td class="max-w-[18rem] px-3 py-2"><span class="flex min-w-0 items-center gap-2"><MeetStatusPill :text="BADGE[x.state][0]" :tone="BADGE[x.state][1]" data-testid="bulk-person-reg" /><span v-if="regDetail(x)" class="min-w-0 truncate" :class="x.state === 'reg_failed' ? 'text-ink-red-7' : 'text-ink-gray-6'" :title="regDetail(x)">{{ regDetail(x) }}</span></span></td>
                <td class="px-3 py-2" data-testid="bulk-person-link">
                  <span v-if="!linkText(x)" class="text-ink-gray-4">–</span>
                  <template v-else><span :class="x.state === 'send_failed' ? 'text-ink-red-7' : x.state === 'sent' ? 'text-ink-gray-8' : 'text-ink-gray-6'">{{ linkText(x) }}</span><span v-if="x.sent?.at" class="text-ink-gray-5"> · {{ relativeTime(x.sent.at) }}</span></template>
                </td>
                <td class="max-w-[14rem] px-3 py-2" data-testid="bulk-person-response"><span v-if="responseText(x)" class="block truncate" :class="x.callbackDue ? 'text-ink-red-7' : 'text-ink-gray-8'" :title="responseText(x)">{{ responseText(x) }}</span><span v-else class="text-ink-gray-4">–</span></td>
                <td class="whitespace-nowrap px-3 py-2"><Button v-if="x.next" size="sm" :icon-left="NEXT_ICON[x.next.label]" :label="x.next.label" :data-testid="`bulk-person-next-${x.inviteId || x.key}`" @click.stop="openStep(x)" /><Button v-else-if="canResend(x)" size="sm" variant="ghost" icon-left="lucide-send" label="Send again" :data-testid="`bulk-person-resend-${x.inviteId || x.key}`" @click.stop="openStep(x)" /></td>
              </template>
              <td v-if="sup" class="w-40 max-w-[10rem] px-3 py-2"><span v-if="!x.owner" class="text-ink-gray-5">Not assigned</span><div v-else class="min-w-0" :title="withId(x)"><span class="block truncate text-ink-gray-7">{{ x.ownerName }}</span><span v-if="empId(x.owner)" class="block text-xs tabular-nums text-ink-gray-5" data-testid="bulk-owner-id">{{ empId(x.owner) }}</span></div></td>
            </tr>
            <tr v-if="!people.length"><td :colspan="sup ? 7 : 6" class="px-4 py-10 text-center text-ink-gray-6">{{ emptyText }}</td></tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
