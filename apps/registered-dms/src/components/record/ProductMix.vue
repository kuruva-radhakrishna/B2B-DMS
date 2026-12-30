<script setup>
// Portfolio: product mix (PFI-005; reworked 29 Dec 2026). One strip of the whole AUM by product, then the products in
// two families (mutual funds, fixed income) with each family's total, and the products the BA's clients do not hold yet
// (a cross-sell cue). Display only: rows come from services/portfolio.js (charts.mix).
import { computed } from 'vue'
import StackStrip from './StackStrip.vue'
import { cat } from '@mh/core-ui/dash/tones.js'
import { inr } from '@/utils/format'
import { money } from '@/services/portfolio'

const props = defineProps({ rows: { type: Array, default: () => [] } }) // [{ key, label, amount, pct }]
const FAMILIES = [
  { key: 'mf', label: 'Mutual funds', match: (k) => k.startsWith('MF') },
  { key: 'fi', label: 'Fixed income', match: (k) => ['FD', 'NCD', 'RBI Bond', 'Capital Gain Bond'].includes(k) },
  { key: 'other', label: 'Others', match: () => true },
]
const held = computed(() => props.rows.filter((r) => r.amount > 0))
const colorOf = (key) => cat(Math.max(0, held.value.findIndex((r) => r.key === key)))
const strip = computed(() => held.value.map((r) => ({ label: r.label, count: r.amount, color: colorOf(r.key) })))
const total = computed(() => held.value.reduce((t, r) => t + r.amount, 0))
const groups = computed(() => {
  const left = [...held.value]; const out = []
  for (const f of FAMILIES) {
    const rows = left.filter((r) => f.match(r.key)); for (const r of rows) left.splice(left.indexOf(r), 1)
    if (rows.length) { const amount = rows.reduce((t, r) => t + r.amount, 0); out.push({ ...f, rows, amount, pct: total.value ? Math.round((amount / total.value) * 100) : 0 }) }
  }
  return out
})
// not held: the BA's own Product Interests first (a ready conversation), then the rest (30 Dec 2026)
const notHeld = computed(() => props.rows.filter((r) => !(r.amount > 0) && r.key !== 'Others'))
const wanted = computed(() => notHeld.value.filter((r) => r.interested).map((r) => r.label))
const missing = computed(() => notHeld.value.filter((r) => !r.interested).map((r) => r.label))
const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { month: 'short', year: 'numeric' }) : '')
const sub = (r) => [r.clients ? `${r.clients} client${r.clients === 1 ? '' : 's'}` : '', r.last ? `last bought ${when(r.last)}` : ''].filter(Boolean).join(' · ')
</script>
<template>
  <div data-testid="portfolio-mix">
    <p v-if="!held.length" class="text-sm text-ink-gray-5">No holdings yet.</p>
    <template v-else>
      <StackStrip :rows="strip" :height="18" legend="none" :format="money" />
      <div class="mt-4 space-y-4">
        <div v-for="g in groups" :key="g.key">
          <div class="mb-1.5 flex items-baseline justify-between border-b pb-1 text-xs font-medium uppercase tracking-wide text-ink-gray-5">{{ g.label }}<span class="normal-case tracking-normal tabular-nums text-ink-gray-7">{{ money(g.amount) }} · {{ g.pct }}%</span></div>
          <ul class="space-y-1.5 text-sm">
            <li v-for="r in g.rows" :key="r.key" class="flex items-start gap-2" :title="`${r.label}: ${inr(r.amount)}`" :data-product="r.key">
              <span class="mt-1.5 size-2.5 shrink-0 rounded-[3px]" :style="{ background: colorOf(r.key) }" />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-ink-gray-8">{{ r.label }}</span>
                <span v-if="sub(r)" class="block truncate text-xs text-ink-gray-5" data-testid="mix-sub">{{ sub(r) }}</span>
              </span>
              <span class="tabular-nums text-ink-gray-9">{{ money(r.amount) }}</span>
              <span class="w-9 text-right text-xs tabular-nums text-ink-gray-5 leading-5">{{ r.pct }}%</span>
            </li>
          </ul>
        </div>
      </div>
      <p v-if="wanted.length" class="mt-4 flex items-start gap-1.5 rounded-4 border border-outline-amber-2 bg-surface-amber-1 px-2.5 py-1.5 text-xs text-ink-amber-8" data-testid="portfolio-wanted">
        <span class="lucide-lightbulb mt-px size-3.5 shrink-0" /><span><b class="font-medium">Interested, not held yet:</b> {{ wanted.join(', ') }}. The BA picked {{ wanted.length === 1 ? 'this' : 'these' }} as Product Interest, but none of their clients hold {{ wanted.length === 1 ? 'it' : 'them' }}.</span>
      </p>
      <p v-if="missing.length" :class="wanted.length ? 'mt-2' : 'mt-4'" class="flex items-start gap-1.5 rounded-4 bg-surface-gray-1 px-2.5 py-1.5 text-xs text-ink-gray-6" data-testid="portfolio-not-held">
        <span class="lucide-sparkles mt-px size-3.5 shrink-0 text-ink-gray-5" /><span><b class="font-medium text-ink-gray-7">Not held yet:</b> {{ missing.join(', ') }}</span>
      </p>
    </template>
  </div>
</template>
