<script setup>
// Ownership History (Fig 15423; D03 §10). Admin only, Investors only. Read-only, built from Client Transfers.
import { computed } from 'vue'
import { Dialog } from 'frappe-ui'
import { useDb } from '@/stores/db'
import { clientName } from '@/services/lifecycle'
import { fmtDate, DAY } from '@/utils/format'
import { addMonths, remDays } from '@/services/lifecycle'
import { LIMITS } from '@/data/masters'

const props = defineProps({ clientId: String })
const open = defineModel('open', { default: false })
const db = useDb()
const client = computed(() => db.clientById(props.clientId))
const hist = computed(() => [...(client.value?.ownershipHistory || [])].sort((a, b) => b.from - a.from))
function dur(from, to) {
  const days = Math.max(0, Math.round(((to || Date.now()) - from) / DAY))
  const m = Math.floor(days / 30)
  return m >= 1 ? `${m} month${m === 1 ? '' : 's'}` : `${days} day${days === 1 ? '' : 's'}`
}
const specialists = computed(() => new Set(hist.value.map((h) => h.userId)).size)
const firstFrom = computed(() => (hist.value.length ? Math.min(...hist.value.map((h) => h.from)) : null))
const current = computed(() => hist.value.find((h) => !h.to))
// Status line under the current holder (product owner, 29 Dec 2026): ownership time and activity are separate clocks, so
// "13 months with John" is shown with when the BA was Active, when it became Inactive and when it leaves the book.
// Same rules as the record's status line (6 months without a transaction: Inactive; 12: the Inactive BA Queue).
const status = computed(() => {
  const c = client.value; const h = current.value; if (!c || !h || c.stage !== 'Investor') return null
  const left = remDays(c); const inDays = `${left} day${left === 1 ? '' : 's'}`
  if (c.invStatus === 'Prospect') {
    const end = c.invClockStart + LIMITS.PROSPECT_INVESTOR_DAYS * DAY
    return { tone: left <= 7 ? 'red' : 'gray', parts: [{ label: 'New BA', text: `since ${fmtDate(c.registeredAt || c.invClockStart)}` }, { label: 'First transaction due', text: `by ${fmtDate(end)} (${inDays})` }] }
  }
  if (c.invStatus === 'Active' && c.lastInvDate) {
    const end = addMonths(c.lastInvDate, LIMITS.ACTIVE_MONTHS)
    return { tone: 'green', parts: [{ label: 'Active', text: `last transaction ${fmtDate(c.lastInvDate)}` }, { label: 'Becomes Inactive', text: `on ${fmtDate(end)} unless there is a transaction` }] }
  }
  if (c.reassignedUntil) return { tone: left <= 7 ? 'red' : 'amber', parts: [{ label: 'Inactive', text: `assigned from the Inactive BA Queue on ${fmtDate(h.from)}` }, { label: 'Back to the queue', text: `on ${fmtDate(c.reassignedUntil)} unless there is a transaction (${inDays})` }] }
  const last = c.lastInvDate || c.invClockStart
  const inactiveOn = addMonths(last, LIMITS.ACTIVE_MONTHS); const queueOn = addMonths(last, LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS)
  return { tone: left <= 7 ? 'red' : 'amber', parts: [
    ...(inactiveOn > h.from ? [{ label: 'Active', text: `${fmtDate(h.from)} – ${fmtDate(inactiveOn)}` }] : []),
    { label: 'Inactive', text: `since ${fmtDate(inactiveOn)}${inactiveOn <= h.from ? ' (before this RM)' : ''}${c.lastInvDate ? ` · last transaction ${fmtDate(c.lastInvDate)}` : ''}` },
    { label: 'Moves to the Inactive BA Queue', text: `on ${fmtDate(queueOn)} unless there is a transaction (${inDays})` },
  ] }
})
const TONE = { green: 'border-outline-green-2 bg-surface-green-1 text-ink-green-8', amber: 'border-outline-amber-2 bg-surface-amber-1 text-ink-amber-8', red: 'border-outline-red-2 bg-surface-red-1 text-ink-red-8', gray: 'border-outline-gray-2 bg-surface-gray-1 text-ink-gray-7' }
</script>
<template>
  <Dialog v-model:open="open" size="3xl">
    <template #title>
      <div>
        <h3 class="text-xl font-semibold text-ink-gray-9">Ownership History — {{ clientName(client) }}</h3>
        <p class="mt-1 text-sm text-ink-gray-6">Every RM and Book Code this Registered BA has been held under, in order.</p>
      </div>
    </template>
    <div class="grid grid-cols-3 gap-3">
      <div class="rounded-6 border p-3"><div class="text-2xl font-semibold">{{ specialists }}</div><div class="text-sm text-ink-gray-5">RMs held this record</div></div>
      <div class="rounded-6 border p-3"><div class="text-2xl font-semibold">{{ firstFrom ? dur(firstFrom) : '-' }}</div><div class="text-sm text-ink-gray-5">Total time on book</div></div>
      <div class="rounded-6 border p-3"><div class="text-2xl font-semibold">{{ current ? db.userById(current.userId)?.name.split(' ')[0] : '-' }}</div><div class="text-sm text-ink-gray-5">Current holder{{ current ? ` — ${dur(current.from)} so far` : '' }}</div></div>
    </div>
    <table class="mt-4 w-full text-sm">
      <thead class="bg-surface-gray-2 text-ink-gray-6"><tr><th class="px-3 py-2 text-left font-medium">RM</th><th class="px-3 text-left font-medium">Book Code</th><th class="px-3 text-left font-medium">From</th><th class="px-3 text-left font-medium">To</th><th class="px-3 text-left font-medium">Duration</th></tr></thead>
      <tbody>
        <template v-for="(h, i) in hist" :key="i"><tr class="border-b">
          <td class="px-3 py-2">{{ db.userById(h.userId)?.name }} <span class="text-ink-gray-5">{{ db.userById(h.userId)?.mhf_id }}</span></td>
          <td class="px-3 tabular">{{ h.dataCode || '-' }}</td>
          <td class="px-3">{{ fmtDate(h.from) }}</td>
          <td class="px-3">{{ h.to ? fmtDate(h.to) : 'Current' }}</td>
          <td class="px-3">{{ dur(h.from, h.to) }}{{ h.to ? '' : ' (ongoing)' }}</td>
        </tr>
        <tr v-if="!h.to && status" class="border-b" data-testid="ownership-status">
          <td colspan="5" class="px-3 pb-3">
            <div class="flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-6 border px-3 py-2 text-sm" :class="TONE[status.tone]">
              <template v-for="(s, si) in status.parts" :key="si"><span v-if="si" class="lucide-chevron-right size-3.5 opacity-50" /><span><b class="font-medium">{{ s.label }}</b> {{ s.text }}</span></template>
            </div>
          </td>
        </tr></template>
        <tr v-if="!hist.length"><td colspan="5" class="px-3 py-6 text-center text-ink-gray-5">No ownership history recorded.</td></tr>
      </tbody>
    </table>
    <p class="mt-3 text-xs text-ink-gray-5">Ordered most recent first. This history is generated automatically from every Client Transfer that touched this record — it cannot be edited manually.</p>
  </Dialog>
</template>
