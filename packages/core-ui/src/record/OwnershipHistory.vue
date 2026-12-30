<script setup>
// History tab of a record (Admin only), both websites. The timeline comes from ownershipHistory.js.
// Product owner, 28 Dec 2026: a run of entries with no owner in the Pool (Pool calls, Inactive Pool periods, back in the
// Active Pool) is folded into ONE row with a summary; it opens on click. Owners, conversions and Junk stay their own rows.
import { computed, ref } from 'vue'
import { initials, fmtDate, fmtDateTime } from '../format.js'

const props = defineProps({
  timeline: { type: Object, required: true },
  user: { type: Function, required: true }, // id -> user
  roleLabel: { type: Function, default: (r) => r },
})
const who = (e) => (e.owner ? props.user(e.owner) : null)
const byName = (e) => (e.by && e.by !== e.owner ? props.user(e.by)?.name : '')
const duration = (d) => (d < 1 ? 'Less than a day' : `${d} day${d === 1 ? '' : 's'}`)

const POOLISH = ['Pool', 'Inactive Pool']
const folds = (e) => !e.owner && POOLISH.includes(e.stage)
/** rows: { entry } or { group: [entries, newest first] } for 2+ no-owner Pool entries in a row */
const rows = computed(() => {
  const out = []
  for (const e of props.timeline.entries) {
    const last = out[out.length - 1]
    if (folds(e) && last?.run) last.run.push(e)
    else out.push(folds(e) ? { run: [e] } : { entry: e })
  }
  return out.map((r) => (r.run ? (r.run.length > 1 ? { group: r.run } : { entry: r.run[0] }) : r))
})
function summary(g) {
  const calls = g.filter((e) => e.stage === 'Inactive Pool')
  const nc = calls.filter((e) => /not connected/.test(e.reason)).length
  const callers = new Set(calls.map((e) => e.by).filter(Boolean)).size
  const parts = []
  if (calls.length) parts.push(`${calls.length} Pool call${calls.length === 1 ? '' : 's'} not taken${nc ? ` (${nc} not connected)` : ''}, each followed by ${calls.length === 1 ? 'an Inactive Pool period' : 'Inactive Pool periods'} of 30 days`)
  if (callers) parts.push(`called by ${callers} ${callers === 1 ? 'person' : 'people'}`)
  const imported = g.find((e) => /^(Imported to the Pool|Record created)/.test(e.reason))
  if (imported) parts.unshift(`${imported.reason.replace(/^Imported to the Pool/, 'Imported')} on ${fmtDate(imported.from)}`)
  const other = g.length - calls.length - (imported ? 1 : 0) - g.filter((e) => /^Back in the Active Pool/.test(e.reason)).length
  if (other) parts.push(`${other} other Pool ${other === 1 ? 'entry' : 'entries'}`)
  return parts.join(' · ') || `${g.length} Pool entries`
}
const span = (g) => ({ from: g[g.length - 1].from, until: g[0].until, days: g.reduce((t, e) => t + e.days, 0), current: !g[0].until })
const open = ref(new Set())
const toggle = (i) => { const s = new Set(open.value); s.has(i) ? s.delete(i) : s.add(i); open.value = s }
</script>
<template>
  <div class="p-5" data-testid="ownership-history">
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h3 class="text-lg font-semibold text-ink-gray-9">Ownership history (Admin only)</h3>
      <span class="text-sm text-ink-gray-5">{{ timeline.entries.length }} {{ timeline.entries.length === 1 ? 'entry' : 'entries' }}</span>
    </div>
    <p class="mb-5 mt-1 text-sm text-ink-gray-6" data-testid="history-origin">
      Source: {{ timeline.source }}<template v-if="timeline.importedAt">, added {{ fmtDate(timeline.importedAt) }}</template>
      · Stages: {{ timeline.stages.join(' → ') }}
      <template v-if="timeline.releases != null"> · Releases to Pool: {{ timeline.releases }}</template>
    </p>
    <ol class="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:border-l before:border-outline-gray-2">
      <template v-for="(r, i) in rows" :key="i">
        <!-- a folded run of no-owner Pool entries -->
        <li v-if="r.group" class="relative flex gap-3" data-testid="history-group">
          <span class="z-10 flex size-8 shrink-0 items-center justify-center rounded-full border text-2xs font-semibold" :class="span(r.group).current ? 'bg-surface-gray-7 text-white' : 'bg-surface-gray-2 text-ink-gray-7'">
            <span class="lucide-user-x size-3.5" />
          </span>
          <div class="min-w-0 flex-1">
            <button class="flex w-full flex-wrap items-center justify-between gap-2 text-left text-base" :aria-expanded="open.has(i)" data-testid="history-group-toggle" @click="toggle(i)">
              <p class="text-ink-gray-6">
                <span :class="open.has(i) ? 'lucide-chevron-down' : 'lucide-chevron-right'" class="mr-1 inline-block size-4 align-[-3px] text-ink-gray-5" />
                <span class="font-medium text-ink-gray-7">No owner</span> · <span class="font-medium text-ink-gray-8">Pool</span>
                <span class="ml-1 text-sm text-ink-gray-5">{{ r.group.length }} entries</span>
              </p>
              <span class="whitespace-nowrap text-sm tabular-nums text-ink-gray-5">{{ fmtDateTime(span(r.group).from) }} → {{ span(r.group).current ? 'Current' : fmtDateTime(span(r.group).until) }}</span>
            </button>
            <div class="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-6 border px-3 py-2 text-sm">
              <span class="text-ink-gray-7">{{ summary(r.group) }}</span>
              <span class="flex shrink-0 items-center gap-2 text-ink-gray-5">
                <span class="tabular-nums">{{ duration(span(r.group).days) }}</span>
                <span v-if="span(r.group).current" class="rounded-full bg-surface-green-2 px-2 py-0.5 text-xs font-medium text-ink-green-7">Current</span>
              </span>
            </div>
            <ol v-if="open.has(i)" class="mt-2 divide-y rounded-6 border text-sm" data-testid="history-group-items">
              <li v-for="(e, k) in r.group" :key="k" class="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                <span class="text-ink-gray-7"><span class="font-medium text-ink-gray-8">{{ e.stage }}</span> · {{ e.reason }}<template v-if="byName(e)"> · by {{ byName(e) }}</template>
                  <template v-if="e.batchOf"> · now in {{ user(e.batchOf)?.name }}'s Pool batch</template></span>
                <span class="whitespace-nowrap tabular-nums text-ink-gray-5">{{ fmtDate(e.from) }} → {{ e.until ? fmtDate(e.until) : 'Current' }} · {{ duration(e.days) }}</span>
              </li>
            </ol>
          </div>
        </li>
        <!-- a single entry -->
        <li v-else class="relative flex gap-3" data-testid="history-entry">
          <span class="z-10 flex size-8 shrink-0 items-center justify-center rounded-full border text-2xs font-semibold" :class="!r.entry.until ? 'bg-surface-gray-7 text-white' : 'bg-surface-gray-2 text-ink-gray-7'">
            <template v-if="who(r.entry)">{{ initials(who(r.entry).name) }}</template><span v-else class="lucide-user-x size-3.5" />
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center justify-between gap-2 text-base">
              <p class="text-ink-gray-6">
                <template v-if="who(r.entry)"><span class="font-medium text-ink-gray-9">{{ who(r.entry).name }} ({{ who(r.entry).mhf_id }})</span> · {{ roleLabel(who(r.entry).role) }}</template>
                <span v-else class="font-medium text-ink-gray-7">No owner</span>
                · <span class="font-medium text-ink-gray-8">{{ r.entry.stage }}</span>
              </p>
              <span class="whitespace-nowrap text-sm tabular-nums text-ink-gray-5">{{ fmtDateTime(r.entry.from) }} → {{ r.entry.until ? fmtDateTime(r.entry.until) : 'Current' }}</span>
            </div>
            <div class="mt-1.5 flex flex-wrap items-center justify-between gap-3 rounded-6 border px-3 py-2 text-sm">
              <span class="text-ink-gray-7">
                {{ r.entry.reason }}<template v-if="byName(r.entry)"> · by {{ byName(r.entry) }}</template><template v-if="r.entry.code"> · Book Code {{ r.entry.code }}</template>
                <template v-if="r.entry.batchOf"> · now in {{ user(r.entry.batchOf)?.name }}'s Pool batch</template>
              </span>
              <span class="flex shrink-0 items-center gap-2 text-ink-gray-5">
                <span class="tabular-nums">{{ duration(r.entry.days) }}</span>
                <span v-if="!r.entry.until" class="rounded-full bg-surface-green-2 px-2 py-0.5 text-xs font-medium text-ink-green-7">Current</span>
              </span>
            </div>
          </div>
        </li>
      </template>
    </ol>
    <p v-if="!timeline.entries.length" class="py-16 text-center text-base text-ink-gray-7">No ownership history recorded.</p>
  </div>
</template>
