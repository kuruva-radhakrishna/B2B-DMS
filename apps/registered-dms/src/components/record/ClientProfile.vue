<script setup>
// Portfolio & Insights: who the BA's clients are (product owner, 29 Dec 2026), to understand the BA's business. COUNTS
// only, never a client (PFI-003, GEN-020). Display only: the figures come from the platform feed (services/portfolio.js).
// Reworked the same day ("all graphs are the same, keep what is different"): headline numbers, then four views that each
// answer one question with its own kind of chart:
//   Age            - columns by age band; minors and senior citizens in their own colours
//   Where the money sits - clients against AUM by holding size (how concentrated the book is)
//   Where they live - city tier strip and the top states
//   Client mix     - one card of thin strips: how they invest, residency, holding type, gender, occupation, risk, tenure
import { computed } from 'vue'
import { Tooltip } from 'frappe-ui'
import StackStrip from './StackStrip.vue'
import { money } from '@/services/portfolio'

const props = defineProps({ profile: Object, investStyle: Object })
const nf = (v) => Number(v || 0).toLocaleString('en-IN')
const pctOf = (v, of) => (of ? Math.round((v / of) * 100) : 0)
const p = computed(() => props.profile)
const heads = computed(() => [
  { key: 'clients', icon: 'lucide-users', label: 'Clients', value: p.value.total, sub: `${nf(p.value.people)} people` },
  { key: 'minors', icon: 'lucide-baby', label: 'Minors', value: p.value.minors, sub: `${pctOf(p.value.minors, p.value.people)}% of people` },
  { key: 'seniors', icon: 'lucide-hourglass', label: 'Senior citizens', value: p.value.seniors, sub: `${pctOf(p.value.seniors, p.value.people)}% of people` },
  { key: 'nri', icon: 'lucide-plane', label: 'NRIs', value: p.value.nri, sub: `${pctOf(p.value.nri, p.value.total)}% of clients` },
  { key: 'women', icon: 'lucide-user-round', label: 'Women', value: p.value.women, sub: `${pctOf(p.value.women, p.value.people)}% of people` },
  { key: 'nonind', icon: 'lucide-building-2', label: 'HUFs and companies', value: p.value.total - p.value.people, sub: `${pctOf(p.value.total - p.value.people, p.value.total)}% of clients` },
])

// Age: columns; minors amber, seniors violet, the rest the accent
const ageCols = computed(() => {
  const rows = p.value.age; const max = Math.max(1, ...rows.map((r) => r.count))
  return rows.map((r, i) => ({ ...r, short: r.label.replace(/ \(.*\)$/, '').replace('Senior citizen', '60+').replace('Minor', '<18'), h: Math.round((r.count / max) * 100), pct: pctOf(r.count, p.value.people),
    color: i === 0 ? 'var(--viz-4)' : i === rows.length - 1 ? 'var(--viz-7)' : 'var(--viz-accent)' }))
})
const median = computed(() => { // the band holding the middle person
  let run = 0; const half = p.value.people / 2
  for (const r of p.value.age) { run += r.count; if (run >= half) return r.label.replace(/ \(.*\)$/, '') }
  return '–'
})

// Where the money sits: clients against AUM by holding size
const size = computed(() => p.value.size)
const sizeClients = computed(() => size.value.map((r) => ({ label: r.label, count: r.count })))
const sizeAum = computed(() => size.value.map((r) => ({ label: r.label, count: r.aum, display: money(r.aum) })))
const concentration = computed(() => {
  // the top two bands, going lower until they hold at least one client (no "0% of clients hold 0%", 30 Dec 2026)
  let from = size.value.length - 2
  while (from > 0 && !size.value.slice(from).some((r) => r.count)) from--
  const big = size.value.slice(from); const c = big.reduce((t, r) => t + r.count, 0); const a = big.reduce((t, r) => t + r.aum, 0)
  const ta = size.value.reduce((t, r) => t + r.aum, 0)
  return { clients: pctOf(c, p.value.total), aum: pctOf(a, ta), from: ['₹0', '₹1 L', '₹5 L', '₹25 L', '₹1 Cr'][from] || big[0]?.label }
})
// dependence on a few clients (30 Dec 2026): the largest client's and the largest three's share of the clients' AUM.
// Flagged at 40% / 65%. Percentages only: no client is identified.
const top = computed(() => { const x = p.value.concentration; return x ? { ...x, high: x.top1 >= 40 || x.top3 >= 65 } : null })

// Where they live
const states = computed(() => { const max = Math.max(1, ...p.value.states.map((s) => s.count)); return p.value.states.map((s) => ({ ...s, w: Math.round((s.count / max) * 100), pct: pctOf(s.count, p.value.total) })) })

// Client mix
const mix = computed(() => {
  const P = p.value; const s = props.investStyle
  return [
    ...(s ? [{ key: 'invest', title: 'How they invest', rule: 'By the way they have bought: SIP and lumpsum, SIP only, lumpsum or fixed income only, or no purchase in the platform’s history.', rows: [['SIP + lumpsum', s.both], ['SIP only', s.sipOnly], ['Lumpsum only', s.lumpsumOnly], ['No purchase', s.none]].map(([label, count]) => ({ label, count: count || 0 })) }] : []),
    { key: 'risk', title: 'Risk profile', rule: 'The risk profile recorded for each client; “Not assessed” has none yet.', rows: P.risk, colors: ['var(--viz-3)', 'var(--viz-1)', 'var(--viz-8)', 'var(--viz-grid)'] },
    { key: 'residency', title: 'Residency', rule: 'Resident Indians, NRIs and OCI card holders and foreign nationals, from KYC.', rows: P.residency },
    { key: 'holder', title: 'Holding type', rule: 'Alone, jointly, as an HUF, or as a company, firm or trust.', rows: P.holder },
    { key: 'occupation', title: 'Occupation', rule: 'People only: individuals and joint holders (by the first holder).', rows: P.occupation },
    { key: 'gender', title: 'Gender', rule: 'People only: individuals and joint holders (by the first holder).', rows: P.gender, colors: ['var(--viz-1)', 'var(--viz-5)'] },
    { key: 'tenure', title: 'Client since', rule: 'How long each has been a client of this BA, from the first transaction.', rows: P.tenure, ordered: true },
  ].map((m) => ({ ...m, rows: m.rows.map((r, i) => ({ label: r.label, count: r.count, color: m.colors?.[i] })) }))
})
</script>
<template>
  <section class="space-y-4" data-testid="portfolio-profile">
    <div class="flex items-center gap-2 text-base font-medium text-ink-gray-8">Client profile<Tooltip text="Who the BA’s clients are, as counts from the platform’s KYC data. No client is ever named here."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
    <!-- headline numbers -->
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="profile-heads">
      <div v-for="h in heads" :key="h.key" class="min-w-0 rounded-6 border p-3" :data-head="h.key">
        <div class="flex items-center gap-1.5 text-xs text-ink-gray-5"><span :class="h.icon" class="size-3.5 shrink-0 text-ink-gray-4" /><span class="leading-tight">{{ h.label }}</span></div>
        <div class="mt-1 text-xl leading-tight tabular-nums text-ink-gray-9">{{ nf(h.value) }}</div>
        <div class="text-xs tabular-nums text-ink-gray-5">{{ h.sub }}</div>
      </div>
    </div>

    <div class="grid gap-5 lg:grid-cols-3">
      <!-- Age -->
      <section class="min-w-0 rounded-6 border p-4" data-testid="profile-age">
        <div class="mb-1 flex items-center justify-between text-sm font-medium text-ink-gray-8">Age<Tooltip text="People only: individuals and joint holders (by the first holder). HUFs and companies have no age."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
        <div class="mb-3 text-xs text-ink-gray-5">Most clients are {{ median }}</div>
        <div class="flex h-36 items-end gap-2.5">
          <div v-for="c in ageCols" :key="c.label" class="flex h-full min-w-0 flex-1 flex-col items-center justify-end" :title="`${c.label}: ${nf(c.count)} (${c.pct}%)`">
            <span class="mb-1 text-xs font-medium tabular-nums text-ink-gray-8">{{ nf(c.count) }}</span>
            <div class="w-full max-w-[34px] rounded-t-[5px]" :style="{ height: `${Math.max(3, c.h * 0.78)}%`, background: c.color }" />
          </div>
        </div>
        <div class="mt-1.5 flex gap-2.5 border-t pt-1.5">
          <div v-for="c in ageCols" :key="c.label" class="min-w-0 flex-1 text-center"><div class="truncate text-[11px] text-ink-gray-7">{{ c.short }}</div><div class="text-[10px] tabular-nums text-ink-gray-5">{{ c.pct }}%</div></div>
        </div>
      </section>

      <!-- Where the money sits -->
      <section class="min-w-0 rounded-6 border p-4" data-testid="profile-size">
        <div class="mb-1 flex items-center justify-between text-sm font-medium text-ink-gray-8">Where the money sits<Tooltip text="Clients by the current value of their holdings with this BA (top strip), and the AUM each group holds (bottom strip). Each client is in the band of their own holding, so a band’s AUM is always within its range. The BA’s own investment is not included."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
        <div class="mb-3 text-xs text-ink-gray-5"><b class="font-semibold text-ink-gray-9">{{ concentration.clients }}%</b> of clients (above {{ concentration.from }}) hold <b class="font-semibold text-ink-gray-9">{{ concentration.aum }}%</b> of the AUM</div>
        <p v-if="top" class="-mt-1 mb-3 flex items-start gap-1.5 rounded-4 px-2.5 py-1.5 text-xs" :class="top.high ? 'border border-outline-amber-2 bg-surface-amber-1 text-ink-amber-8' : 'bg-surface-gray-1 text-ink-gray-6'" data-testid="profile-top-clients" :data-high="top.high">
          <span :class="top.high ? 'lucide-triangle-alert' : 'lucide-users'" class="mt-px size-3.5 shrink-0" />
          <span title="The BA’s own investment is not counted here.">The largest client holds <b class="font-semibold">{{ top.top1 }}%</b> of the clients’ AUM, the largest three <b class="font-semibold">{{ top.top3 }}%</b>.<template v-if="top.high"> The business depends on a few clients.</template></span>
        </p>
        <div class="mb-1 text-[11px] text-ink-gray-5">Clients</div>
        <StackStrip :rows="sizeClients" ordered legend="none" />
        <div class="mb-1 mt-2.5 text-[11px] text-ink-gray-5">AUM</div>
        <StackStrip :rows="sizeAum" ordered legend="none" :format="money" />
        <table class="mt-3 w-full text-xs">
          <tr v-for="(r, i) in size" :key="r.label" class="border-t first:border-0">
            <td class="py-1"><span class="mr-1.5 inline-block size-2 rounded-[2px] align-middle" :style="{ background: `var(--viz-heat-${i + 1})` }" />{{ r.label }}</td>
            <td class="py-1 text-right tabular-nums text-ink-gray-8">{{ nf(r.count) }}</td>
            <td class="w-16 py-1 text-right tabular-nums text-ink-gray-8">{{ money(r.aum) }}</td>
          </tr>
        </table>
      </section>

      <!-- Where they live -->
      <section class="min-w-0 rounded-6 border p-4" data-testid="profile-location">
        <div class="mb-3 flex items-center justify-between text-sm font-medium text-ink-gray-8">Where they live<Tooltip text="From the client’s KYC address: city tier, and the five states with the most clients."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
        <StackStrip :rows="p.tier" ordered />
        <ul class="mt-4 space-y-2">
          <li v-for="(s, i) in states" :key="s.label" class="text-sm">
            <div class="flex items-baseline gap-2">
              <span class="w-4 text-right text-xs tabular-nums text-ink-gray-4">{{ s.label === 'Other states' ? '' : i + 1 }}</span>
              <span class="min-w-0 flex-1 truncate" :class="s.label === 'Other states' ? 'text-ink-gray-5' : 'text-ink-gray-8'">{{ s.label }}</span>
              <span class="tabular-nums text-ink-gray-9">{{ nf(s.count) }}</span>
              <span class="w-8 text-right text-xs tabular-nums text-ink-gray-5">{{ s.pct }}%</span>
            </div>
            <div class="ml-6 mt-1 h-1.5 overflow-hidden rounded-full bg-surface-gray-2"><div class="h-full rounded-full" :style="{ width: `${s.w}%`, background: s.label === 'Other states' ? 'var(--viz-axis)' : 'var(--viz-accent)' }" /></div>
          </li>
        </ul>
      </section>
    </div>

    <!-- Client mix -->
    <section class="rounded-6 border p-4" data-testid="profile-mix">
      <div class="mb-4 text-sm font-medium text-ink-gray-8">Client mix</div>
      <div class="grid gap-x-8 gap-y-5 md:grid-cols-2">
        <div v-for="m in mix" :key="m.key" :data-testid="`profile-${m.key}`">
          <div class="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-gray-6">{{ m.title }}<Tooltip :text="m.rule"><span class="lucide-info size-3.5 text-ink-gray-4" /></Tooltip></div>
          <StackStrip :rows="m.rows" :ordered="!!m.ordered" />
        </div>
      </div>
    </section>
  </section>
</template>
