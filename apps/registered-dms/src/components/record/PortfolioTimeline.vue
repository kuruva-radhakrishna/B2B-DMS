<script setup>
// Portfolio & Insights: the BA's transactions over time (product owner, 29 Dec 2026), weekly (26 weeks) or monthly
// (12 months): amounts, number of transactions, unique clients who transacted and new clients, average ticket size; and
// the SIP book over 12 months (beside it: the slot, the fund houses). How the clients invest is in ClientProfile. Counts and totals only (PFI-003). Display only: the
// figures come from services/portfolio.js (timelineOf).
import { ref, computed } from 'vue'
import { Tooltip } from 'frappe-ui'
import LineChart from '@mh/core-ui/components/dash/LineChart.vue'
import ColumnChart from '@mh/core-ui/components/dash/ColumnChart.vue'
import { compact } from '@mh/core-ui/dash/tones.js'
import FlowChart from './FlowChart.vue'
import { inr } from '@/utils/format'
import { money } from '@/services/portfolio'

const props = defineProps({ timeline: Object, cadence: Object }) // cadence: { label, months, perMonth } over the last 12 complete months
const CADENCE_TONE = { Regular: 'text-ink-green-7', Occasional: 'text-ink-amber-8', Sporadic: 'text-ink-red-6', 'No transactions': 'text-ink-gray-5' }
const period = ref('monthly') // monthly | weekly
const metric = ref('amount') // amount | txns | clients | ticket
const PERIODS = [['weekly', 'Weekly'], ['monthly', 'Monthly']]
const METRICS = [['amount', 'Amount'], ['txns', 'Transactions'], ['clients', 'Clients'], ['ticket', 'Average ticket']]
const RULES = {
  amount: 'Above the line: money in from SIP instalments (new SIPs and renewals) and lumpsum (with fixed income). Below: redemptions. Dot: net inflow.',
  txns: 'Number of transactions: new SIPs, lumpsum and fixed income purchases, and redemptions. SIP renewals (later instalments) are money in, shown under Amount, but not new transactions.',
  clients: 'Unique clients who made at least one transaction, and clients whose first ever transaction fell in that week or month. Counts only.',
  ticket: 'Average size of a new purchase: the first instalment of each new SIP and each lumpsum or fixed income purchase.',
}
const rows = computed(() => props.timeline[period.value])
const tot = computed(() => props.timeline.totals[period.value])
const span = computed(() => (period.value === 'weekly' ? '26 weeks' : '12 months'))
const nf = (v) => Number(v || 0).toLocaleString('en-IN')
const columns = computed(() => rows.value.map((r) => ({ key: r.key, label: r.label, title: r.title, partial: r.partial, segments: [
  { key: 'sip', label: 'New SIPs', tone: 'dark', value: r.sipNewCount },
  { key: 'lumpsum', label: 'Lumpsum and fixed income', tone: 'mid', value: r.lumpsumCount },
  { key: 'redemption', label: 'Redemptions', tone: 'crit', value: r.redemptionCount },
] })))
const legend = [{ label: 'New SIPs', tone: 'dark' }, { label: 'Lumpsum and fixed income', tone: 'mid' }, { label: 'Redemptions', tone: 'crit' }]
const labels = computed(() => rows.value.map((r, i, a) => (period.value === 'weekly' && i !== a.length - 1 && (i % 4 || i >= a.length - 2) ? '' : r.label)))
const titles = computed(() => rows.value.map((r) => r.title))
const clientLines = computed(() => [
  { key: 'clients', label: 'Clients who transacted', color: 'var(--viz-accent)', values: rows.value.map((r) => r.clients) },
  { key: 'new', label: 'New clients', color: 'var(--viz-i)', values: rows.value.map((r) => r.newClients), dashed: true },
])
const ticketLines = computed(() => [{ key: 'ticket', label: 'Average ticket', color: 'var(--viz-accent)', values: rows.value.map((r) => r.avgTicket) }])
const bookLines = computed(() => [{ key: 'monthly', label: 'SIP book a month', color: 'var(--viz-accent)', values: props.timeline.sipBook.map((s) => s.monthly) }])
const bookCounts = computed(() => [{ key: 'count', label: 'Running SIPs', color: 'var(--viz-i)', values: props.timeline.sipBook.map((s) => s.count) }])
const rupees = (v) => money(v)
</script>
<template>
  <section class="min-w-0 rounded-6 border p-4" data-testid="portfolio-timeline">
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <div class="mr-auto flex items-center gap-2 text-base font-medium text-ink-gray-8">Transactions over time<Tooltip :text="RULES[metric]"><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
      <div class="flex rounded-6 bg-surface-gray-2 p-0.5 text-sm" role="tablist" aria-label="What to show">
        <button v-for="[k, l] in METRICS" :key="k" type="button" role="tab" :aria-selected="metric === k" class="rounded-[5px] px-2.5 py-1" :class="metric === k ? 'bg-surface-white text-ink-gray-9 shadow-sm' : 'text-ink-gray-6 hover:text-ink-gray-8'" :data-metric="k" @click="metric = k">{{ l }}</button>
      </div>
      <div class="flex rounded-6 bg-surface-gray-2 p-0.5 text-sm" role="tablist" aria-label="Period">
        <button v-for="[k, l] in PERIODS" :key="k" type="button" role="tab" :aria-selected="period === k" class="rounded-[5px] px-2.5 py-1" :class="period === k ? 'bg-surface-white text-ink-gray-9 shadow-sm' : 'text-ink-gray-6 hover:text-ink-gray-8'" :data-period="k" @click="period = k">{{ l }}</button>
      </div>
    </div>
    <!-- the period in numbers -->
    <div class="mb-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-3 xl:grid-cols-6" data-testid="timeline-totals">
      <div v-if="cadence" class="rounded-4 bg-surface-gray-1 px-3 py-2" data-testid="timeline-cadence">
        <div class="flex items-center gap-1 text-xs text-ink-gray-5">Investing cadence<Tooltip text="In how many of the last 12 complete months the BA’s clients made a new purchase (a new SIP or a lumpsum or fixed income purchase; SIP renewals and redemptions do not count). 9–12 months: Regular · 4–8: Occasional · 1–3: Sporadic."><span class="lucide-info size-3" /></Tooltip></div>
        <div class="truncate" :title="`${cadence.months} of 12 months · ${cadence.perMonth} new purchases a month on average`"><span class="font-medium" :class="CADENCE_TONE[cadence.label]">{{ cadence.label }}</span> <span class="text-xs text-ink-gray-5">· {{ cadence.months }}/12 months · {{ cadence.perMonth }}/month</span></div>
      </div>
      <div class="rounded-4 bg-surface-gray-1 px-3 py-2"><div class="text-xs text-ink-gray-5">Money in · {{ span }}</div><div class="tabular text-ink-gray-9" :title="inr(tot.inflow)">{{ rupees(tot.inflow) }}</div></div>
      <div class="rounded-4 bg-surface-gray-1 px-3 py-2"><div class="text-xs text-ink-gray-5">Redemptions</div><div class="tabular text-ink-gray-9" :title="inr(tot.redemption)">{{ rupees(tot.redemption) }}<span v-if="tot.inflow" class="ml-1 text-xs" :class="tot.redemption > tot.inflow ? 'text-ink-red-6' : 'text-ink-gray-5'" data-testid="timeline-redemption-ratio">{{ Math.round((tot.redemption / tot.inflow) * 100) }}% of money in</span></div></div>
      <div class="rounded-4 bg-surface-gray-1 px-3 py-2"><div class="text-xs text-ink-gray-5">Transactions</div><div class="tabular text-ink-gray-9">{{ nf(tot.txns) }}</div></div>
      <div class="rounded-4 bg-surface-gray-1 px-3 py-2"><div class="text-xs text-ink-gray-5">New clients</div><div class="tabular text-ink-gray-9">{{ nf(tot.newClients) }}</div></div>
      <div class="rounded-4 bg-surface-gray-1 px-3 py-2"><div class="text-xs text-ink-gray-5">Busiest {{ period === 'weekly' ? 'week' : 'month' }}</div><div class="truncate text-ink-gray-9" :title="tot.busiest ? `${tot.busiest.title}: ${tot.busiest.txns} transactions` : ''">{{ tot.busiest ? `${period === 'weekly' ? tot.busiest.label : tot.busiest.title.replace(' to date', '')} · ${tot.busiest.txns}` : '–' }}</div></div>
    </div>
    <FlowChart v-if="metric === 'amount'" :months="rows" :every="period === 'weekly' ? 4 : 1" />
    <ColumnChart v-else-if="metric === 'txns'" :columns="columns" :legend="legend" :per="period === 'weekly' ? 'week' : 'month'" :height="190" values />
    <LineChart v-else-if="metric === 'clients'" :labels="labels" :titles="titles" :lines="clientLines" :height="210" values />
    <p v-else-if="!rows.some((r) => r.avgTicket)" class="py-16 text-center text-sm text-ink-gray-5">No purchases in these {{ span }}.</p>
    <LineChart v-else :labels="labels" :titles="titles" :lines="ticketLines" :format="compact" :height="210" values />
  </section>
  <div class="grid gap-5 lg:grid-cols-2">
    <section class="min-w-0 rounded-6 border p-4" data-testid="portfolio-sipbook">
      <div class="mb-3 flex items-center justify-between text-base font-medium text-ink-gray-8">SIP book over 12 months<Tooltip text="Monthly amount of the SIPs running at each month-end, and how many there were; the last point is today."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
      <div class="mb-1 text-xs text-ink-gray-5">Monthly amount</div>
      <LineChart :labels="timeline.sipBook.map((s) => s.label)" :titles="timeline.sipBook.map((s) => s.title)" :lines="bookLines" :format="compact" :height="160" values />
      <div class="mb-1 mt-3 text-xs text-ink-gray-5">Running SIPs</div>
      <LineChart :labels="timeline.sipBook.map((s) => s.label)" :titles="timeline.sipBook.map((s) => s.title)" :lines="bookCounts" :height="120" values />
    </section>
    <slot name="beside" />
  </div>
</template>
