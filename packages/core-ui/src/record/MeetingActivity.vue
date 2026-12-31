<script setup>
// Meeting Activity tab of a record, both websites. Rows come from meetingActivity.js. 29 Dec 2026: two tabs, 1-1 meetings
// and 1-many meets, each with its own four figures and a table with the type of meeting, where it ran (Zoom, Google Meet,
// in person), the status, the attendance, join and leave times and who set it up.
import { computed, ref, watch } from 'vue'
import MeetStatusPill from '../meet/MeetStatusPill.vue'
import { STATUS, meetingFigures } from './meetingActivity.js'
import { fmtDayDate, fmtTimeShort } from '../format.js'
import { RECORDING_MISSING, RECORDING_NO_SHOW } from '../meet/recording.js'

const props = defineProps({ rows: { type: Array, required: true } })
const TABS = [['one', '1-1 meetings'], ['many', '1-many meets']]
const groups = computed(() => ({ one: props.rows.filter((r) => r.group === 'one'), many: props.rows.filter((r) => r.group !== 'one') }))
const tab = ref(groups.value.one.length || !groups.value.many.length ? 'one' : 'many')
// open on a tab that has something
watch(groups, (g) => { const other = tab.value === 'one' ? 'many' : 'one'; if (!g[tab.value].length && g[other].length) tab.value = other })
const shown = computed(() => groups.value[tab.value])
const f = computed(() => meetingFigures(shown.value))
const figures = computed(() => [
  { key: 'invited', label: tab.value === 'one' ? 'Meetings set up' : 'Times registered / invited', value: f.value.invited },
  { key: 'attended', label: 'Times attended', value: f.value.attended },
  { key: 'rate', label: 'Attendance rate', value: f.value.rate == null ? '-' : `${f.value.rate}%`, sub: f.value.past ? `of ${f.value.past} past meeting${f.value.past === 1 ? '' : 's'}` : 'No past meetings' },
  { key: 'time', label: 'Total time attended', value: f.value.time },
])
const bar = { attended: 'bg-surface-green-7', live: 'bg-surface-blue-7', progress: 'bg-surface-blue-7', missed: 'bg-surface-red-7' }
</script>
<template>
  <div class="p-5">
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h3 class="text-lg font-semibold text-ink-gray-9">Meeting Activity</h3>
      <div class="flex rounded-6 bg-surface-gray-2 p-0.5 text-sm" role="tablist" aria-label="Kind of meeting">
        <button v-for="[k, l] in TABS" :key="k" type="button" role="tab" :aria-selected="tab === k" class="flex items-center gap-1.5 rounded-[5px] px-3 py-1"
          :class="tab === k ? 'bg-surface-white text-ink-gray-9 shadow-sm' : 'text-ink-gray-6 hover:text-ink-gray-8'" :data-testid="`meeting-tab-${k}`" @click="tab = k">
          {{ l }}<span class="rounded-full bg-surface-gray-3 px-1.5 text-2xs tabular-nums text-ink-gray-7">{{ groups[k].length }}</span>
        </button>
      </div>
    </div>
    <div class="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div v-for="x in figures" :key="x.key" class="rounded-8 border p-3" :data-testid="`meeting-figure-${x.key}`">
        <div class="text-sm text-ink-gray-5">{{ x.label }}</div>
        <div class="mt-1 text-2xl font-semibold tabular-nums text-ink-gray-9">{{ x.value }}</div>
        <div v-if="x.sub" class="mt-0.5 text-xs text-ink-gray-5">{{ x.sub }}</div>
      </div>
    </div>
    <div v-if="!shown.length" class="flex flex-col items-center gap-2 py-16 text-center">
      <div class="rounded-full bg-surface-gray-2 p-3 text-ink-gray-5"><span class="lucide-video size-6" /></div>
      <p class="text-base text-ink-gray-7">{{ tab === 'one' ? 'No 1-1 meetings with this BA yet.' : 'Not registered for any 1-many meet yet.' }}</p>
    </div>
    <div v-else class="overflow-x-auto rounded-8 border">
      <table class="w-full text-left text-sm" data-testid="meeting-activity-table">
        <thead class="bg-surface-gray-2 text-ink-gray-6">
          <tr class="whitespace-nowrap">
            <th class="px-2.5 py-2 font-medium">Meeting</th><th class="px-2.5 py-2 font-medium">Type</th><th class="px-2.5 py-2 font-medium">Date</th><th class="px-2.5 py-2 font-medium">Status</th>
            <th class="px-2.5 py-2 font-medium">Attended / total</th><th class="px-2.5 py-2 font-medium">Join → Leave</th><th class="px-2.5 py-2 font-medium">{{ tab === 'one' ? 'Set up by' : 'Invited by' }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in shown" :key="r.key" class="border-t align-top" data-testid="meeting-activity-row">
            <td class="min-w-36 px-2.5 py-2">
              <div class="font-medium text-ink-gray-8">{{ r.name }}</div>
              <div v-if="r.person" class="text-xs text-ink-gray-5">{{ r.person }}</div>
            </td>
            <td class="whitespace-nowrap px-2.5 py-2">
              <div class="text-ink-gray-8">{{ r.meetType || r.type }}</div>
              <div class="flex items-center gap-1 text-xs text-ink-gray-5"><span :class="r.mode === 'In person' ? 'lucide-map-pin' : 'lucide-video'" class="size-3" />{{ r.mode }}</div>
            </td>
            <td class="whitespace-nowrap px-2.5 py-2">
              <router-link v-if="r.to" :to="r.to" class="font-medium text-ink-blue-7 hover:underline">{{ fmtDayDate(r.at) }}</router-link>
              <span v-else class="text-ink-gray-8">{{ fmtDayDate(r.at) }}</span>
              <div class="text-xs text-ink-gray-5">{{ fmtTimeShort(r.at) }}</div>
            </td>
            <td class="whitespace-nowrap px-2.5 py-2"><MeetStatusPill :text="STATUS[r.status].text" :tone="STATUS[r.status].tone" :title="r.note || STATUS[r.status].text" />
              <div v-if="r.recording === 'missing'" class="mt-1"><MeetStatusPill :text="RECORDING_MISSING" tone="failed" data-testid="recording-missing-pill" /></div>
              <div v-else-if="r.recording === 'noshow'" class="mt-1 text-xs text-ink-gray-5">{{ RECORDING_NO_SHOW }}</div>
              <div v-if="r.verify" class="mt-1 text-xs" :class="/^Verified|^Known/.test(r.verify) ? 'text-ink-green-7' : r.verify === 'Unverified guest' ? 'text-ink-amber-8' : 'text-ink-gray-6'" data-testid="meeting-activity-verify">{{ r.verify }}</div>
            </td>
            <td class="min-w-28 whitespace-nowrap px-2.5 py-2">
              <template v-if="r.pct != null">
                <div class="flex justify-between gap-2 text-xs tabular-nums text-ink-gray-7"><span>{{ r.minutes }} / {{ r.total }} min</span><span>{{ r.pct }}%<template v-if="r.level"> · {{ r.level }}</template></span></div>
                <div class="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-gray-3"><div class="h-full rounded-full" :class="bar[r.status]" :style="{ width: `${r.pct}%` }" /></div>
              </template>
              <span v-else class="text-xs text-ink-gray-5">{{ r.total ? `- / ${r.total} min` : '-' }}</span>
            </td>
            <td class="whitespace-nowrap px-2.5 py-2 tabular-nums text-ink-gray-7">
              <template v-if="r.join">{{ fmtTimeShort(r.join) }} → {{ r.leave ? fmtTimeShort(r.leave) : 'in progress' }}<div v-if="r.sessions > 1" class="text-xs text-ink-gray-5">{{ r.sessions }} sessions (rejoined)</div></template>
              <span v-else class="text-ink-gray-5">-</span>
            </td>
            <td class="whitespace-nowrap px-2.5 py-2 text-ink-gray-7">{{ r.invitedBy || '-' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
