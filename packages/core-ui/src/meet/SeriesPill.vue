<script setup>
// product owner 28 Dec 2026: recurring 1-Many meets - "Series · 3 of 10" on a session, the rule in its tooltip.
import { computed } from 'vue'
import { seriesPosition, seriesSummary } from './recurrence.js'

const props = defineProps({ meets: { type: Array, required: true }, meet: { type: Object, default: null } })
const pos = computed(() => (props.meet?.seriesId ? seriesPosition(props.meets, props.meet) : null))
const summary = computed(() => (pos.value ? seriesSummary(props.meets, props.meet) : ''))
</script>
<template>
  <span v-if="pos" class="shrink-0 whitespace-nowrap rounded-full bg-surface-gray-2 px-2 py-0.5 text-xs font-normal text-ink-gray-7" :title="summary" data-testid="series-pill">Series · {{ pos.n }} of {{ pos.of }}</span>
</template>
