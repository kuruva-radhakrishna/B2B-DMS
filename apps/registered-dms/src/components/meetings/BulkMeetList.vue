<script setup>
// Events → Bulk Meet: the list of meets, for every role (product owner, 28 Dec 2026: bulk meets live in Events, Defaults
// included). Tabs: Upcoming · Live now · Past · Cancelled · Defaults (Admin). No pinned card (product owner, 28 Dec 2026). Every number is the viewer's own people (bulkViewRows: own
// and team's, Admin everyone) and opens the meet's People tab with exactly those people.
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import { useDb } from '@/stores/db'
import BulkDefaults from '@/components/meetings/BulkDefaults.vue'
import { SITE } from '@/site'
import { isAdmin, isSupervisor } from '@/services/access'
import { refreshMeets, visibleMeets, canManageBulkMeets, bulkMeetPill, meetRecordingNeed, bulkViewRows, bulkViewPeople, bulkViewPeopleBefore, pullLive, liveRows } from '@/services/meetings'
import { RECORDING_MISSING } from '@mh/core-ui/meet/recording.js'
import { audienceLabel, audienceHasSite, isPortalTrainingMeet } from '@mh/core-ui/meet/bulk.js' // meet type pill: product owner 28 Dec 2026
import { liveCounts } from '@mh/core-ui/meet/live.js'
import MeetStatusPill from '@mh/core-ui/meet/MeetStatusPill.vue'
import { meetRange } from '@mh/core-ui/meet/time.js'
import SeriesPill from '@mh/core-ui/meet/SeriesPill.vue' // recurring 1-Many meets: product owner 28 Dec 2026

const db = useDb(); const route = useRoute(); const router = useRouter()
const manage = computed(() => canManageBulkMeets())
// each website lists only its own meets; a person sees the meets they can invite to (Admin: all of them)
const mine = computed(() => (isAdmin() ? db.meetCache.filter((m) => audienceHasSite(m.audience, SITE.key)) : visibleMeets()))
const BY = { upcoming: (m) => m.status === 'scheduled', live: (m) => m.status === 'live', past: (m) => m.status === 'ended', cancelled: (m) => m.status === 'cancelled' }
const sorted = (k) => mine.value.filter(BY[k]).sort((a, b) => (k === 'upcoming' || k === 'live' ? a.start - b.start : b.start - a.start))
const liveMeets = computed(() => sorted('live'))
const TABS = computed(() => [['upcoming', 'Upcoming'], ['live', 'Live now'], ['past', 'Past'], ['cancelled', 'Cancelled'], ...(manage.value ? [['defaults', 'Defaults']] : [])])
const tab = computed({ get: () => (TABS.value.some((t) => t[0] === route.query.tab) ? route.query.tab : 'upcoming'), set: (v) => router.replace({ query: { tab: v } }) })
const loading = ref(true); const failed = ref('')
async function load() { loading.value = true; failed.value = ''; const r = await refreshMeets(); loading.value = false; if (!r.ok) failed.value = r.message }
onMounted(load)
watch(() => liveMeets.value.map((m) => m.meetId).join(), () => liveMeets.value.forEach((m) => pullLive(m.meetId)), { immediate: true })

const list = computed(() => (tab.value === 'defaults' ? [] : sorted(tab.value)))

/** One meet in the viewer's own people, one person each: the same rows as the meet's People tab. */
function statsOf(m) {
  const rows = bulkViewRows(m.meetId)
  const before = bulkViewPeopleBefore(m.meetId, rows)
  const cell = (l) => ({ n: l.length, ids: l.map((x) => x.inviteId || x.eventId) })
  const sent = cell(before.filter((x) => x.state === 'sent'))
  if (m.status === 'ended') {
    const after = bulkViewPeople(m.meetId, rows)
    return { registered: cell(after), linkSent: sent, attended: cell(after.filter((x) => x.state === 'present')) }
  }
  let toCall = before.filter((x) => x.next).length
  if (m.status === 'live') { const c = liveCounts(liveRows(m.meetId).filter((r) => r.state !== 'untracked')); toCall = c.not_joined + c.left + c.trouble }
  return { interested: cell(before.filter((x) => x.state !== 'not_interested')), registered: cell(before.filter((x) => ['not_sent', 'sent', 'send_failed'].includes(x.state))), linkSent: sent, toCall }
}
const stats = computed(() => Object.fromEntries(list.value.map((m) => [m.meetId, statsOf(m)])))
const COLS = computed(() => ({
  upcoming: [['interested', 'Interested'], ['registered', 'Registered'], ['linkSent', 'Link sent'], ['toCall', 'To call']],
  live: [['registered', 'Registered'], ['linkSent', 'Link sent'], ['toCall', 'To call']],
  past: [['registered', 'Registered'], ['linkSent', 'Link sent'], ['attended', 'Attended']],
  cancelled: [],
})[tab.value] || [])

const whoText = (w) => (w?.mode === 'all' ? 'All employees' : w?.mode === 'teams' ? `${w.teams.length} team${w.teams.length === 1 ? '' : 's'}` : `${(w?.people || []).length} people`)
const open = (m, query = {}) => router.push({ path: `/events/bulk/${m.meetId}`, query })
const callList = (m) => open(m, { tab: 'people', ...(m.status === 'live' ? {} : { filter: 'needs_call' }) })
const openCount = (m, key, label) => {
  if (key === 'toCall') return callList(m)
  const ids = stats.value[m.meetId][key].ids
  return open(m, key === 'interested' || m.status === 'live' ? { tab: 'people' } : { tab: 'people', ids: ids.join(','), from: label })
}
const numberOf = (m, key) => (key === 'toCall' ? stats.value[m.meetId].toCall : stats.value[m.meetId][key].n)
const scopeText = computed(() => (isAdmin() ? `everyone in ${SITE.name}` : isSupervisor() ? 'you and your team' : 'your own clients'))
const EMPTY = { upcoming: 'No bulk meet is scheduled.', live: 'No bulk meet is running now.', past: 'No past bulk meets.', cancelled: 'No cancelled bulk meets.' }
</script>
<template>
  <div class="flex min-h-0 flex-1 flex-col pt-2" data-testid="bulk-list">
    <nav class="flex shrink-0 gap-5 overflow-x-auto border-b border-outline-gray-1 px-5" role="tablist">
      <button v-for="t in TABS" :key="t[0]" role="tab" :aria-selected="tab === t[0]" class="-mb-px whitespace-nowrap border-b-2 py-2.5 text-base" :class="tab === t[0] ? 'border-ink-gray-9 font-medium text-ink-gray-9' : 'border-transparent text-ink-gray-6 hover:text-ink-gray-8'" :data-testid="`meets-tab-${t[0]}`" @click="tab = t[0]">{{ t[1] }}<span v-if="t[0] === 'live' && liveMeets.length" class="ml-1.5 inline-block size-2 rounded-full bg-surface-red-6 align-middle" aria-hidden="true" /></button>
    </nav>
    <div class="dms-scroll min-h-0 flex-1 overflow-auto px-5 py-4">
      <p v-if="failed" class="mb-3 flex items-center gap-2 rounded-4 bg-surface-amber-1 px-3 py-2 text-sm text-ink-amber-8" role="alert"><span class="min-w-0 flex-1">{{ failed }} Showing the meets as last read.</span><Button size="sm" label="Retry" @click="load" /></p>
      <BulkDefaults v-if="tab === 'defaults'" />
      <template v-else>
        <div v-if="loading && !list.length" class="space-y-2" aria-busy="true" aria-label="Loading bulk meets"><div v-for="i in 4" :key="i" class="h-10 animate-pulse rounded-6 bg-surface-gray-2" /></div>
        <p v-else-if="!list.length" class="py-10 text-center text-base text-ink-gray-6" data-testid="meets-empty">{{ EMPTY[tab] }}<template v-if="tab === 'upcoming' && manage"> <button type="button" class="font-medium text-ink-gray-9 underline" data-testid="meets-empty-create" @click="router.push('/events/bulk/new')">Create a 1-Many meet</button></template></p>
        <!-- phone: one card per meet -->
        <ul v-if="list.length" class="divide-y divide-outline-gray-1 rounded-8 border border-outline-gray-2 sm:hidden" data-testid="meets-cards">
          <li v-for="m in list" :key="m.meetId" class="cursor-pointer px-3 py-2.5" @click="open(m)">
            <div class="flex items-center gap-2"><span class="min-w-0 flex-1 truncate font-medium text-ink-gray-9">{{ m.topic }}</span><SeriesPill :meets="db.meetCache" :meet="m" /><span v-if="isPortalTrainingMeet(m)" class="shrink-0 whitespace-nowrap rounded-full bg-surface-blue-1 px-2 py-0.5 text-xs font-normal text-ink-blue-8" data-testid="meet-type-pill">Portal Training</span><MeetStatusPill :text="bulkMeetPill(m).text" :tone="bulkMeetPill(m).tone" class="shrink-0" /><MeetStatusPill v-if="meetRecordingNeed(m) === 'missing'" :text="RECORDING_MISSING" tone="failed" /></div>
            <div class="truncate text-sm text-ink-gray-6">{{ meetRange(m.start, m.duration) }}</div>
            <div v-if="COLS.length" class="truncate text-sm text-ink-gray-6">{{ COLS.map((c) => `${numberOf(m, c[0])} ${c[1].toLowerCase()}`).join(' · ') }}</div>
          </li>
        </ul>
        <div v-if="list.length" class="dms-scroll hidden overflow-x-auto rounded-8 border border-outline-gray-2 sm:block">
          <table class="w-full min-w-[860px] text-sm" :data-testid="`meets-${tab}`">
            <thead class="text-left text-ink-gray-6"><tr class="border-b border-outline-gray-1">
              <th class="px-3 py-2 font-normal">Topic</th><th class="px-3 py-2 font-normal">Type</th><th class="px-3 py-2 font-normal">Date &amp; time</th>
              <th class="px-3 py-2 font-normal">Audience</th><th v-if="manage" class="px-3 py-2 font-normal">Who can invite</th>
              <th v-for="c in COLS" :key="c[0]" class="px-3 py-2 text-right font-normal">{{ c[1] }}</th>
              <th class="px-3 py-2 font-normal">{{ tab === 'cancelled' ? 'Reason' : 'Status' }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="m in list" :key="m.meetId" class="cursor-pointer border-b border-outline-gray-1 last:border-0 hover:bg-surface-gray-1" :data-testid="`meet-row-${m.meetId}`" @click="open(m)">
                <td class="max-w-[20rem] px-3 py-2 font-medium text-ink-gray-9" :title="m.topic"><div class="flex items-center gap-1.5"><span class="min-w-0 truncate">{{ m.topic }}</span><SeriesPill :meets="db.meetCache" :meet="m" /><span v-if="isPortalTrainingMeet(m)" class="shrink-0 whitespace-nowrap rounded-full bg-surface-blue-1 px-2 py-0.5 text-xs font-normal text-ink-blue-8" data-testid="meet-type-pill">Portal Training</span></div></td>
                <td class="px-3 py-2 text-ink-gray-7">{{ m.type }}</td>
                <td class="whitespace-nowrap px-3 py-2 tabular-nums text-ink-gray-7">{{ meetRange(m.start, m.duration) }}</td>
                <td class="px-3 py-2 text-ink-gray-7">{{ audienceLabel(m.audience) }}</td>
                <td v-if="manage" class="px-3 py-2 text-ink-gray-7">{{ whoText(m.whoCanInvite) }}</td>
                <td v-for="c in COLS" :key="c[0]" class="px-3 py-2 text-right tabular-nums">
                  <button type="button" class="text-ink-gray-9 enabled:hover:underline" :disabled="!numberOf(m, c[0])" :data-testid="`meet-count-${c[0]}`" @click.stop="openCount(m, c[0], c[1])">{{ numberOf(m, c[0]) }}</button>
                </td>
                <td v-if="tab === 'cancelled'" class="max-w-[20rem] truncate px-3 py-2 text-ink-gray-7" :title="m.cancelReason">{{ m.cancelReason || '–' }}</td>
                <td v-else class="whitespace-nowrap px-3 py-2" :data-testid="`meet-row-status-${m.meetId}`"><MeetStatusPill :text="bulkMeetPill(m).text" :tone="bulkMeetPill(m).tone" /><MeetStatusPill v-if="meetRecordingNeed(m) === 'missing'" class="ml-1.5" :text="RECORDING_MISSING" tone="failed" data-testid="recording-missing-pill" /></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p class="mt-2 text-xs text-ink-gray-6">Numbers are people: {{ scopeText }}.</p>
      </template>
    </div>
  </div>
</template>
