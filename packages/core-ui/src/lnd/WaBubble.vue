<script setup>
// One WhatsApp message as the person sees it: template name, the attached file, the words, and the reply buttons.
// sent = a logged message (green), otherwise a message still to come (dashed). Used by the step editor's preview, the
// track page and the enrolment page (product owner 29 Dec 2026: see what goes out before it goes).
const props = defineProps({ msg: Object, sent: Boolean, bare: Boolean }) // bare: no template name (step editor preview)
const quick = () => props.msg.quickReplies || props.msg.quick || []
const kb = (b) => (b ? `${Math.max(1, Math.round(b / 1024))} KB` : '')
</script>
<template>
  <div class="rounded-6 px-3 py-2 text-sm text-ink-gray-8 shadow-sm" :class="sent ? 'bg-dms-wasent' : 'border border-dashed border-outline-gray-3 bg-surface-base'" data-testid="enrol-msg">
    <div v-if="!bare" class="mb-0.5 text-2xs font-medium uppercase tracking-wide text-ink-gray-5">Template · {{ msg.template?.name || msg.template }}</div>
    <div v-if="msg.doc" class="mb-1 flex items-center gap-2 rounded-4 bg-surface-base p-2 ring-1 ring-outline-gray-2"><span class="lucide-file-text size-5 text-ink-red-6" /><span class="min-w-0"><span class="block truncate text-sm font-medium">{{ msg.doc.name }}</span><span class="block text-xs text-ink-gray-5">{{ kb(msg.doc.size) }} · Document</span></span></div>
    <div class="whitespace-pre-line break-words">{{ msg.body }}</div>
    <div v-if="quick().length" class="-mx-3 -mb-2 mt-2 divide-y divide-outline-gray-2 border-t border-outline-gray-2"><div v-for="q in quick()" :key="q" class="flex items-center justify-center gap-1.5 py-1.5 text-sm font-medium text-ink-blue-7"><span class="lucide-reply size-3.5" />{{ q }}</div></div>
  </div>
</template>
