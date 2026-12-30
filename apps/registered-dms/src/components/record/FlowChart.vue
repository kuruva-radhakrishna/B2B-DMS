<script setup>
// PFI-005: inflow (SIP + lumpsum, above the line) against redemptions (below it), with a dot for net inflow.
// Display only; the figures come from services/portfolio.js. Colours: the dashboard tokens (core-ui dash/theme.css).
// 29 Dec 2026: each column prints its inflow above and its redemption below (every n-th column for weeks).
import { computed } from 'vue'
import { toneColor, compact } from '@mh/core-ui/dash/tones.js'
import { inr } from '@/utils/format'

const props = defineProps({ months: { type: Array, default: () => [] }, every: { type: Number, default: 1 } }) // [{ key, label, title, sip, lumpsum, redemption, net }]; every: label every n-th column (weeks)
const HALF = 80
const ROOM = 16 // space for the printed values above and below
const top = computed(() => Math.max(1, ...props.months.map((m) => Math.max(m.sip + m.lumpsum, m.redemption))))
const px = (v) => (v ? Math.max(2, Math.round((v / top.value) * HALF)) : 0)
const PARTS = [['SIP', toneColor('dark')], ['Lumpsum', toneColor('mid')], ['Redemption', toneColor('crit')]]
const signed = (v) => (v < 0 ? '−' : '') + inr(Math.abs(v))
const tip = (m) => `${m.title}: SIP ${inr(m.sip)}, lumpsum ${inr(m.lumpsum)}, redemption ${inr(m.redemption)}, net ${signed(m.net)}`
const shown = (i) => (i % props.every === 0 && i < props.months.length - props.every / 2) || i === props.months.length - 1
const total = computed(() => props.months.reduce((t, m) => ({ inflow: t.inflow + m.sip + m.lumpsum, out: t.out + m.redemption }), { inflow: 0, out: 0 }))
</script>
<template>
  <div>
    <div class="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-gray-6">
      <span v-for="[label, color] in PARTS" :key="label" class="flex items-center gap-1.5"><span class="size-2 rounded-full" :style="{ background: color }" />{{ label }}</span>
      <span class="flex items-center gap-1.5"><span class="size-2 rounded-full border border-outline-gray-5 bg-surface-base" />Net inflow</span>
      <span class="ml-auto tabular text-ink-gray-5">In {{ compact(total.inflow) }} · Out {{ compact(total.out) }}</span>
    </div>
    <div class="flex gap-1.5" data-testid="portfolio-bars">
      <div v-for="(m, i) in months" :key="m.key" class="flex min-w-0 flex-1 flex-col items-center" :title="tip(m)">
        <div class="relative w-full" :style="{ height: `${HALF * 2 + ROOM * 2}px` }">
          <div class="absolute inset-x-0 h-px bg-surface-gray-4" :style="{ top: `${ROOM + HALF}px` }" />
          <span v-if="shown(i) && m.sip + m.lumpsum" class="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium leading-none tabular-nums text-ink-gray-7" :style="{ top: `${ROOM + HALF - px(m.sip + m.lumpsum) - 13}px` }">{{ compact(m.sip + m.lumpsum) }}</span>
          <div class="absolute left-1/2 flex w-[62%] max-w-[22px] -translate-x-1/2 flex-col justify-end" :style="{ top: `${ROOM}px`, height: `${HALF}px` }">
            <div class="w-full rounded-t-[4px]" :style="{ height: `${px(m.lumpsum)}px`, background: PARTS[1][1] }" />
            <div class="w-full" :style="{ height: `${px(m.sip)}px`, background: PARTS[0][1] }" />
          </div>
          <div class="absolute left-1/2 w-[62%] max-w-[22px] -translate-x-1/2 rounded-b-[4px]" :style="{ top: `${ROOM + HALF}px`, height: `${px(m.redemption)}px`, background: PARTS[2][1] }" />
          <span v-if="shown(i) && m.redemption" class="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-medium leading-none tabular-nums text-ink-red-6" :style="{ top: `${ROOM + HALF + px(m.redemption) + 3}px` }">−{{ compact(m.redemption) }}</span>
          <span class="absolute left-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-outline-gray-5 bg-surface-base" :style="{ top: `${ROOM + HALF - (m.net / top) * HALF}px` }" />
        </div>
        <span class="mt-1 whitespace-nowrap text-2xs text-ink-gray-5">{{ shown(i) ? m.label : '&nbsp;' }}</span>
      </div>
    </div>
  </div>
</template>
