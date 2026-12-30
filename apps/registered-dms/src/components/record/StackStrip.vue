<script setup>
// One 100% stacked strip with its legend (Portfolio, 29 Dec 2026): how a whole splits into parts at a glance.
// Ordered parts (age bands, holding sizes, years) take a light-to-dark scale; unordered ones take distinct colours.
// The share is printed inside a part when it is wide enough; the legend gives every part's count and share.
import { computed } from 'vue'
import { cat } from '@mh/core-ui/dash/tones.js'

const props = defineProps({
  rows: { type: Array, default: () => [] }, // [{ label, count, color?, display? }]
  ordered: Boolean,
  height: { type: Number, default: 14 },
  legend: { type: String, default: 'inline' }, // inline | list | none
  format: { type: Function, default: (v) => Number(v || 0).toLocaleString('en-IN') },
})
const total = computed(() => props.rows.reduce((t, r) => t + (r.count || 0), 0))
const HEAT = ['var(--viz-heat-1)', 'var(--viz-heat-2)', 'var(--viz-heat-3)', 'var(--viz-heat-4)', 'var(--viz-heat-5)']
const colorOf = (r, i) => r.color || (props.ordered ? HEAT[Math.min(HEAT.length - 1, Math.round((i / Math.max(1, props.rows.length - 1)) * (HEAT.length - 1)))] : cat(i))
const parts = computed(() => props.rows.map((r, i) => ({ ...r, color: colorOf(r, i), pct: total.value ? (r.count / total.value) * 100 : 0 })))
const pctText = (p) => (p >= 1 || p === 0 ? `${Math.round(p)}%` : '<1%')
// dark parts get white text inside, light ones dark text
const inkOn = (p, i) => (props.ordered && i < 2 ? 'text-ink-gray-8' : 'text-white')
</script>
<template>
  <div>
    <div class="flex w-full overflow-hidden rounded-full bg-surface-gray-2" :style="{ height: `${height}px` }" role="img" :aria-label="parts.map((p) => `${p.label} ${pctText(p.pct)}`).join(', ')">
      <div v-for="(p, i) in parts.filter((x) => x.count > 0)" :key="p.label" class="flex h-full items-center justify-center border-r-2 border-surface-base text-[10px] font-semibold tabular-nums last:border-r-0"
        :class="inkOn(p, parts.indexOf(p))" :style="{ width: `${p.pct}%`, background: p.color, minWidth: '3px' }" :title="`${p.label}: ${format(p.count)} (${pctText(p.pct)})`">
        <span v-if="height >= 14 && p.pct >= 9" class="truncate px-1">{{ pctText(p.pct) }}</span>
      </div>
    </div>
    <div v-if="legend === 'inline'" class="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-xs">
      <span v-for="p in parts" :key="p.label" class="flex items-center gap-1.5" :class="p.count ? 'text-ink-gray-7' : 'text-ink-gray-4'">
        <span class="size-2 shrink-0 rounded-full" :style="{ background: p.count ? p.color : 'var(--viz-grid)' }" />{{ p.label }}
        <b class="font-medium tabular-nums text-ink-gray-9" :class="!p.count && '!text-ink-gray-4'">{{ p.display ?? format(p.count) }}</b>
      </span>
    </div>
    <ul v-else-if="legend === 'list'" class="mt-3 space-y-1.5 text-sm">
      <li v-for="p in parts" :key="p.label" class="flex items-center gap-2" :class="!p.count && 'opacity-50'">
        <span class="size-2.5 shrink-0 rounded-[3px]" :style="{ background: p.color }" />
        <span class="min-w-0 flex-1 truncate text-ink-gray-7">{{ p.label }}</span>
        <span class="tabular-nums text-ink-gray-9">{{ p.display ?? format(p.count) }}</span>
        <span class="w-10 text-right text-xs tabular-nums text-ink-gray-5">{{ pctText(p.pct) }}</span>
      </li>
    </ul>
  </div>
</template>
