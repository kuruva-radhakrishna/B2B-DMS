<script setup>
// product owner 28 Dec 2026: recurring 1-Many meets - the other dates of a series on the meet page; past ones show how many
// attended.
import { wdDayMonth } from './bulk.js'

defineProps({
  sessions: { type: Array, required: true }, // by date
  current: { type: String, required: true },
  attended: { type: Object, default: () => ({}) }, // meetId -> people who attended (ended sessions)
})
defineEmits(['open'])
</script>
<template>
  <div class="flex max-w-full gap-1.5 overflow-x-auto pb-1" aria-label="Sessions" data-testid="session-strip">
    <button v-for="m in sessions" :key="m.meetId" type="button" class="shrink-0 rounded-6 border px-2.5 py-1 text-left text-xs" :class="m.meetId === current ? 'border-outline-gray-5 bg-surface-gray-3 text-ink-gray-9' : 'border-outline-gray-2 text-ink-gray-7 hover:bg-surface-gray-1'" :aria-current="m.meetId === current ? 'true' : undefined" :data-testid="`session-${m.meetId}`" @click="$emit('open', m.meetId)">
      <span class="block whitespace-nowrap font-medium" :class="m.status === 'cancelled' && 'line-through'">{{ wdDayMonth(m.start) }}</span>
      <span class="block whitespace-nowrap text-ink-gray-6">{{ m.status === 'ended' ? `${attended[m.meetId] || 0} attended` : m.status === 'live' ? 'Live now' : m.status === 'cancelled' ? 'Cancelled' : 'Upcoming' }}</span>
    </button>
  </div>
</template>
