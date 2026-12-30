<script setup>
// A small status pill used across the L&D pages (statuses of tracks, enrolments, steps, Library items).
defineProps({ text: String, tone: { type: String, default: 'gray' } })
// literal class names so the style scanner finds them
const cls = {
  gray: 'bg-surface-gray-2 text-ink-gray-7', blue: 'bg-surface-blue-2 text-ink-blue-7', green: 'bg-surface-green-2 text-ink-green-7',
  amber: 'bg-surface-amber-2 text-ink-amber-8', red: 'bg-surface-red-2 text-ink-red-7', violet: 'bg-surface-violet-2 text-ink-violet-7',
}
</script>
<template><span class="inline-flex items-center whitespace-nowrap rounded-4 px-1.5 py-0.5 text-xs font-medium" :class="cls[tone] || cls.gray">{{ text }}</span></template>
