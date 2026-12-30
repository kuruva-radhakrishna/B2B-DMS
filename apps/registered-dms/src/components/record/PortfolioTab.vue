<script setup>
// Portfolio & Insights (PFI-001..007, Registered BAs): the BA's business with Money Honey, for call preparation.
// Totals and counts only: no end client is shown here or anywhere (PFI-003, GEN-020), and no commission.
// Every figure comes from services/portfolio.js (the platform feed); this component only displays.
import { ref, computed, watch } from 'vue'
import { Tooltip } from 'frappe-ui'
import LineChart from '@mh/core-ui/components/dash/LineChart.vue'
import { compact } from '@mh/core-ui/dash/tones.js'
import '@mh/core-ui/dash/theme.css'
import ProductMix from './ProductMix.vue'
import PortfolioTimeline from './PortfolioTimeline.vue'
import ClientProfile from './ClientProfile.vue'
import { inr, fmtDate, now, DAY } from '@/utils/format'
import { loadPortfolio, portfolioView, clockLine, cidsOf, money } from '@/services/portfolio'
import { ONBOARDING_ITEMS, itemOf } from '@/services/onboarding'

const props = defineProps({ client: Object, readonly: Boolean, since: Number })
const state = ref('loading') // loading | ready | down | unknown
const data = ref(null)
const refreshing = ref(false)
async function load(quiet = false) {
  if (quiet) refreshing.value = true; else state.value = 'loading'
  const asked = props.client
  const p = await loadPortfolio(asked)
  refreshing.value = false
  if (asked.id !== props.client.id) return
  data.value = p; state.value = !p ? 'down' : p.unknown ? 'unknown' : 'ready'
}
watch(() => cidsOf(props.client).join(), () => load(), { immediate: true })
// recent activity (30 Dec 2026): the latest date of each kind of event, and how long ago
const ago = (t) => { const n = Math.max(0, Math.floor((now() - t) / DAY)); return n === 0 ? 'today' : n < 60 ? `${n} day${n === 1 ? '' : 's'} ago` : n < 730 ? `${Math.floor(n / 30.4)} months ago` : `${Math.floor(n / 365)} years ago` }
const keyDates = computed(() => {
  if (!v.value) return []
  const k = v.value.kpis; const d = k.dates
  const fresh = (t) => (t && now() - t <= 90 * DAY ? 'text-ink-green-7' : 'text-ink-gray-5') // within 90 days reads as recent
  return [
    { key: 'first', label: 'First transaction', icon: 'lucide-flag', at: k.firstTransaction, tone: 'text-ink-gray-5' },
    { key: 'last', label: 'Last transaction', icon: 'lucide-arrow-right-left', at: k.lastTransaction, tone: fresh(k.lastTransaction) },
    { key: 'newClient', label: 'Last new client', icon: 'lucide-user-plus', at: d.newClient, tone: fresh(d.newClient), extra: `${d.newClients90 || 0} in 90 days`, none: 'No clients yet' },
    { key: 'newSip', label: 'Last new SIP', icon: 'lucide-repeat', at: d.newSip, tone: fresh(d.newSip), none: 'No SIP yet' },
    { key: 'sipStopped', label: 'Last SIP stopped', icon: 'lucide-circle-pause', at: d.sipStopped, tone: d.sipStopped && now() - d.sipStopped <= 30 * DAY ? 'text-ink-red-6' : 'text-ink-gray-5', none: 'None stopped' },
    { key: 'redemption', label: 'Last redemption', icon: 'lucide-arrow-down-left', at: d.redemption, tone: d.redemption && now() - d.redemption <= 30 * DAY ? 'text-ink-red-6' : 'text-ink-gray-5', none: 'No redemptions' },
  ]
})
// a New BA with no business yet: the onboarding steps still open (30 Dec 2026)
const openSteps = computed(() => ONBOARDING_ITEMS.filter((i) => itemOf(props.client, i.key).state !== 'Done').map((i) => i.label))

const v = computed(() => (state.value === 'ready' ? portfolioView(props.client, data.value) : null))
const clock = computed(() => clockLine(props.client))
const toneCls = { red: 'border-outline-red-3 bg-surface-red-1 text-ink-red-8', amber: 'border-outline-amber-3 bg-surface-amber-1 text-ink-amber-8', gray: 'border-outline-gray-2 bg-surface-gray-1 text-ink-gray-7' }

const signed = (x) => (x < 0 ? '−' : '') + inr(Math.abs(x))
const changeText = (label, ch) => (!ch ? `${label} –` : `${label} ${ch.amount >= 0 ? '↑' : '↓'} ${money(Math.abs(ch.amount))}${ch.pct == null ? '' : ` (${Math.abs(ch.pct)}%)`}`)
const changeCls = (ch) => (!ch || !ch.amount ? 'text-ink-gray-5' : ch.amount > 0 ? 'text-ink-green-7' : 'text-ink-red-6')
const lines = computed(() => [{ key: 'aum', label: 'AUM', color: 'var(--viz-accent)', values: v.value.charts.aum.values }])
</script>
<template>
  <div class="dash-root space-y-5 p-5" data-accent="i" data-testid="portfolio-tab">
    <div class="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h3 class="text-lg font-semibold text-ink-gray-9">Portfolio &amp; Insights</h3>
        <div class="mt-0.5 inline-flex items-center gap-1 text-xs text-ink-gray-5"><span class="lucide-lock size-3" />Read only, from the Transaction Platform</div>
      </div>
      <div class="flex items-center gap-2">
        <span v-if="v" class="text-sm" :class="v.stale ? 'text-ink-amber-8' : 'text-ink-gray-5'" data-testid="portfolio-asof">Values as of {{ fmtDate(v.asOf) }}<template v-if="v.stale"> · Data may be out of date.</template></span>
        <Tooltip text="Read the Transaction Platform again. Values change once a day, after the market closes.">
          <button type="button" class="flex size-7 items-center justify-center rounded-6 border text-ink-gray-6 hover:bg-surface-gray-2 disabled:opacity-50" :disabled="state === 'loading' || refreshing" aria-label="Refresh" data-testid="portfolio-refresh" @click="load(true)"><span class="lucide-refresh-cw size-3.5" :class="refreshing && 'animate-spin'" /></button>
        </Tooltip>
      </div>
    </div>
    <p v-if="clock" class="rounded-6 border px-3 py-2 text-sm" :class="toneCls[clock.tone]" data-testid="portfolio-clock">{{ clock.text }}</p>
    <p v-if="state === 'loading'" class="py-10 text-center text-ink-gray-5">Loading…</p>
    <p v-else-if="state === 'down'" class="rounded-6 border bg-surface-gray-1 p-4 text-sm text-ink-gray-6">The Transaction Platform could not be reached, so the portfolio is not available right now. Try again in a moment.</p>
    <p v-else-if="state === 'unknown'" class="rounded-6 border bg-surface-gray-1 p-4 text-sm text-ink-gray-6" data-testid="portfolio-unknown">The Transaction Platform has no record for this BA Code, so there is no portfolio to show.</p>
    <template v-else>
      <!-- PFI-004: KPIs -->
      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6" data-testid="portfolio-kpis">
        <div class="rounded-6 border p-3">
          <div class="flex items-center justify-between text-xs text-ink-gray-5">AUM<Tooltip text="Value of all the BA’s clients’ holdings. MoM: against the last month-end. YoY: against the month-end a year back. “–” means not enough history."><span class="lucide-info size-3.5" /></Tooltip></div>
          <div class="mt-1 text-xl tabular text-ink-gray-9" :title="inr(v.kpis.aum)">{{ money(v.kpis.aum) }}</div>
          <div class="text-xs tabular" :class="changeCls(v.kpis.mom)">{{ changeText('MoM', v.kpis.mom) }}</div>
          <div class="text-xs tabular" :class="changeCls(v.kpis.yoy)">{{ changeText('YoY', v.kpis.yoy) }}</div>
        </div>
        <div class="rounded-6 border p-3">
          <div class="flex items-center justify-between text-xs text-ink-gray-5">Net inflow<Tooltip text="SIP instalments, lumpsum and fixed income purchases, less redemptions. Month to date, and since 1 April."><span class="lucide-info size-3.5" /></Tooltip></div>
          <div class="mt-1 text-xl tabular text-ink-gray-9" :title="signed(v.kpis.netFytd)">{{ money(v.kpis.netFytd) }}</div>
          <div class="text-xs text-ink-gray-5">FYTD</div>
          <div class="text-xs tabular text-ink-gray-5" :title="signed(v.kpis.netMtd)">MTD {{ money(v.kpis.netMtd) }}</div>
        </div>
        <div class="rounded-6 border p-3">
          <div class="flex items-center justify-between text-xs text-ink-gray-5">SIP book<Tooltip text="SIPs running on the Values as of date, their monthly amount, and SIPs stopped in the last 30 days."><span class="lucide-info size-3.5" /></Tooltip></div>
          <div class="mt-1 text-xl tabular text-ink-gray-9">{{ v.kpis.sips.count }} <span class="text-sm text-ink-gray-5">SIPs</span></div>
          <div class="text-xs tabular text-ink-gray-5" :title="inr(v.kpis.sips.monthly)">{{ money(v.kpis.sips.monthly) }} a month</div>
          <div class="text-xs tabular text-ink-gray-5">{{ v.kpis.sips.stopped30 }} stopped in 30 days</div>
        </div>
        <div class="rounded-6 border p-3">
          <div class="flex items-center justify-between text-xs text-ink-gray-5">Active clients<Tooltip text="Clients with a purchase or SIP instalment in the last 12 months, or a running SIP, out of all the BA’s clients. Counts only."><span class="lucide-info size-3.5" /></Tooltip></div>
          <div class="mt-1 text-xl tabular text-ink-gray-9">{{ v.kpis.clients.active }} <span class="text-sm text-ink-gray-5">of {{ v.kpis.clients.total }}</span></div>
          <div class="text-xs tabular text-ink-gray-5">{{ v.kpis.clients.pct }}% · 12 months</div>
          <div class="text-xs tabular text-ink-gray-5" data-testid="portfolio-active90">{{ v.kpis.clients.active90 }} in the last 90 days</div>
        </div>
        <div class="rounded-6 border p-3">
          <div class="flex items-center justify-between text-xs text-ink-gray-5">SIP vs lumpsum<Tooltip text="Share of the last 12 months’ gross inflow that came as SIP instalments; the rest is lumpsum and fixed income."><span class="lucide-info size-3.5" /></Tooltip></div>
          <template v-if="v.kpis.sipShare != null">
            <div class="mt-1 text-xl tabular text-ink-gray-9">{{ v.kpis.sipShare }}% <span class="text-sm text-ink-gray-5">SIP</span></div>
            <div class="text-xs tabular text-ink-gray-5">Lumpsum {{ v.kpis.lumpsumShare }}% · 12 months</div>
          </template>
          <div v-else class="mt-1 text-xl text-ink-gray-5">–</div>
        </div>
        <div class="rounded-6 border p-3" data-testid="portfolio-self">
          <div class="flex items-center justify-between text-xs text-ink-gray-5">BA’s own investment<Tooltip text="What the BA has invested in their own name through Money Honey: its current value, its share of the AUM, the BA’s own running SIPs and their latest new purchase. Not counted as a client in the concentration figures."><span class="lucide-info size-3.5" /></Tooltip></div>
          <template v-if="v.kpis.self.aum">
            <div class="mt-1 text-xl tabular text-ink-gray-9" :title="inr(v.kpis.self.aum)">{{ money(v.kpis.self.aum) }}</div>
            <div class="text-xs tabular text-ink-gray-5">{{ v.kpis.self.pct ? `${v.kpis.self.pct}%` : '<1%' }} of AUM<template v-if="v.kpis.self.sips"> · {{ v.kpis.self.sips }} SIP{{ v.kpis.self.sips === 1 ? '' : 's' }}</template></div>
            <div v-if="v.kpis.self.last" class="text-xs tabular text-ink-gray-5">Last bought {{ fmtDate(v.kpis.self.last) }}</div>
          </template>
          <template v-else>
            <div class="mt-1 text-xl text-ink-gray-5">₹0</div>
            <div class="text-xs text-ink-gray-5">Does not invest in their own name yet</div>
          </template>
        </div>
      </div>
      <!-- 30 Dec 2026: recent activity - the latest date of each kind of event -->
      <section v-if="!v.empty" class="rounded-6 border px-4 py-3" data-testid="portfolio-dates">
        <div class="mb-2 flex items-center gap-1.5 text-sm font-medium text-ink-gray-8">Recent activity<Tooltip text="The latest date of each kind of event in the BA’s business. A new client is a client’s first ever transaction (the BA’s own account is not counted). SIP renewals are not new SIPs."><span class="lucide-info size-3.5 text-ink-gray-5" /></Tooltip></div>
        <div class="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 xl:grid-cols-6">
          <div v-for="d in keyDates" :key="d.key" :data-date="d.key">
            <div class="flex items-center gap-1 text-xs text-ink-gray-5"><span :class="d.icon" class="size-3 shrink-0" />{{ d.label }}</div>
            <div class="text-sm text-ink-gray-9">{{ d.at ? fmtDate(d.at) : '–' }}</div>
            <div class="text-xs" :class="d.at ? d.tone : 'text-ink-gray-4'">{{ d.at ? ago(d.at) : d.none }}<template v-if="d.extra"> · {{ d.extra }}</template></div>
          </div>
        </div>
      </section>
      <!-- PFI-006: call preparation -->
      <section class="rounded-6 border p-4">
        <div class="mb-2 text-base font-medium text-ink-gray-8">Before you call</div>
        <ul class="space-y-1.5" data-testid="portfolio-insights">
          <li v-for="t in v.pointers" :key="t.key" class="flex items-start gap-2 rounded-4 border bg-surface-gray-1 px-3 py-1.5 text-sm text-ink-gray-8" :data-pointer="t.key">
            <span class="min-w-0 flex-1"><b class="font-medium">{{ t.title }}:</b> {{ t.text }}</span>
            <Tooltip :text="t.why"><button type="button" class="mt-0.5 flex" :aria-label="`Why: ${t.why}`"><span class="lucide-info size-4 text-ink-gray-5" /></button></Tooltip>
          </li>
          <li v-if="!v.pointers.length" class="text-sm text-ink-gray-5">{{ v.empty ? 'No pointers until the BA’s first transaction.' : 'Nothing unusual in this BA’s figures.' }}</li>
        </ul>
      </section>
      <!-- PFI-005: charts -->
      <div v-if="v.empty" class="rounded-6 border border-dashed bg-surface-gray-1 p-6 text-center text-sm text-ink-gray-6" data-testid="portfolio-empty">
        <span class="lucide-sparkles mx-auto mb-2 block size-6 text-ink-gray-4" />
        <p>No business yet from this BA. Figures will appear after the first transaction is reported.</p>
        <p v-if="openSteps.length" class="mt-1 text-ink-gray-7" data-testid="portfolio-empty-next">Next step: finish onboarding — <b class="font-medium">{{ openSteps.join(' and ') }}</b> still to do.</p>
      </div>
      <div v-else class="grid gap-5 lg:grid-cols-2">
        <section class="min-w-0 rounded-6 border p-4">
          <div class="mb-3 flex items-center justify-between text-base font-medium text-ink-gray-8">AUM over 12 months<Tooltip text="Value at each month-end; the last point is the current value."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
          <LineChart :labels="v.charts.aum.labels" :titles="v.charts.aum.titles" :lines="lines" :format="compact" :height="230" values />
        </section>
        <section class="min-w-0 rounded-6 border p-4">
          <div class="mb-3 flex items-center justify-between text-base font-medium text-ink-gray-8">Product mix<Tooltip text="Current AUM by product, grouped into mutual funds and fixed income, with each product’s share; and the products none of the BA’s clients hold yet."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
          <ProductMix :rows="v.charts.mix" />
        </section>
      </div>
      <!-- 29 Dec 2026: transactions over time (weekly / monthly; the inflow vs redemption chart is its Amount view), the SIP
           book beside the fund houses, and the client profile -->
      <PortfolioTimeline v-if="!v.empty" :timeline="v.timeline" :cadence="v.kpis.cadence">
        <template #beside>
          <section class="min-w-0 rounded-6 border p-4" data-testid="portfolio-amcs">
            <div class="mb-1 flex items-center justify-between text-base font-medium text-ink-gray-8">Fund houses<Tooltip text="Current mutual fund AUM of the five largest fund houses, and the rest together; shares are of mutual fund AUM."><span class="lucide-info size-4 text-ink-gray-5" /></Tooltip></div>
            <p v-if="!v.charts.amcs.length" class="text-sm text-ink-gray-5">No mutual fund holdings.</p>
            <template v-else>
              <div class="mb-4 text-xs text-ink-gray-5">Largest: <b class="font-medium text-ink-gray-8">{{ v.charts.amcs[0].label }}</b> with <b class="font-semibold text-ink-gray-9">{{ v.charts.amcs[0].pct }}%</b> of mutual fund AUM</div>
              <ul class="space-y-3">
                <li v-for="(m, i) in v.charts.amcs" :key="m.key" class="text-sm" :title="`${m.label}: ${inr(m.amount)}`">
                  <div class="mb-1 flex items-baseline gap-2">
                    <span class="w-4 text-right text-xs tabular-nums text-ink-gray-4">{{ m.key === 'rest' ? '' : i + 1 }}</span>
                    <span class="min-w-0 flex-1 truncate" :class="m.key === 'rest' ? 'text-ink-gray-5' : 'text-ink-gray-8'">{{ m.label }}</span>
                    <span class="tabular-nums text-ink-gray-9">{{ money(m.amount) }}</span>
                    <span class="w-9 text-right text-xs tabular-nums text-ink-gray-5">{{ m.pct }}%</span>
                  </div>
                  <div class="ml-6 h-1.5 overflow-hidden rounded-full bg-surface-gray-2"><div class="h-full rounded-full" :style="{ width: `${(m.amount / v.charts.amcs[0].amount) * 100}%`, background: m.key === 'rest' ? 'var(--viz-axis)' : 'var(--viz-accent)', opacity: m.key === 'rest' ? 1 : 1 - i * 0.12 }" /></div>
                </li>
              </ul>
            </template>
          </section>
        </template>
      </PortfolioTimeline>
      <ClientProfile v-if="v.profile" :profile="v.profile" :invest-style="v.timeline?.style" />
    </template>
  </div>
</template>
