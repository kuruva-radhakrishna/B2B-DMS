<script setup>
// Floating Prev / Next on a record (core-ui/clients/recordNav.js), in the page's bottom-right corner over the side panel's
// foot (29 Dec 2026: kept clear of the tab content); a call widget, when open, sits above it. Keeps the open tab. Alt+← / Alt+→ do the same.
import { computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { recordNavFor } from './recordNav.js'
const props = defineProps({
  id: String,
  nameOf: { type: Function, required: true }, // id -> display name, '' when the record no longer opens for this user
})
const route = useRoute(); const router = useRouter()
const nav = computed(() => recordNavFor(props.id, (x) => !!props.nameOf(x)))
function go(to) {
  if (!to) return
  const q = route.query.tab ? { tab: route.query.tab } : {}
  router.push({ path: `/record/${to}`, query: q })
}
function onKey(e) {
  if (!e.altKey || e.ctrlKey || e.metaKey || !nav.value) return
  const t = e.target; if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return
  if (e.key === 'ArrowRight') { e.preventDefault(); go(nav.value.next) }
  else if (e.key === 'ArrowLeft' && nav.value.prev) { e.preventDefault(); go(nav.value.prev) }
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
</script>
<template>
  <div v-if="nav" class="pointer-events-none fixed bottom-3 right-3 z-30 flex items-center gap-1.5" data-testid="record-pager">
    <span class="pointer-events-auto flex h-9 items-center rounded-full border border-outline-gray-2 bg-surface-base/95 px-3 text-xs font-medium tabular text-ink-gray-6 shadow-sm backdrop-blur"
      :title="nav.label ? `Record ${nav.index + 1} of ${nav.total} in ${nav.label}` : ''" data-testid="record-pager-count">{{ nav.index + 1 }} / {{ nav.total }}</span>
    <button v-if="nav.prev" type="button" class="pointer-events-auto flex size-9 items-center justify-center rounded-full border border-outline-gray-2 bg-surface-base/95 text-ink-gray-8 shadow-md backdrop-blur hover:bg-surface-gray-1" aria-label="Previous record"
      :title="`Previous: ${nameOf(nav.prev)} (Alt+←)`" data-testid="record-prev" @click="go(nav.prev)"><span class="lucide-chevron-left size-4" /></button>
    <button type="button" class="pointer-events-auto flex h-9 max-w-[190px] items-center gap-1.5 rounded-full bg-surface-gray-9 pl-4 pr-3 text-sm font-medium text-white shadow-lg hover:bg-surface-gray-8"
      :title="`${nav.wrapped ? 'Back to the first: ' : 'Next: '}${nameOf(nav.next)} (Alt+→)`" data-testid="record-next" @click="go(nav.next)">
      <span class="truncate">Next: {{ nameOf(nav.next) }}</span><span class="lucide-chevron-right size-4 shrink-0" />
    </button>
  </div>
</template>
