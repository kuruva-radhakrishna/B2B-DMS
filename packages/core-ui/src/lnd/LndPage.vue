<script setup>
// L&D page (B2B_08 §2): ONE sidebar entry with two tabs, Tracks and Enrolments (product owner, 28 Dec 2026). Content
// (documents, links, tests) lives in the Document Repository and Quiz; product updates are lists in Broadcasts.
// `tabs` = the tabs this person may open (screens.js lndTabsFor: role + Screen Access); /lnd, or a tab the person may not
// open, goes to the first allowed tab. `lnd` is this website's L&D service (services/lnd.js).
import { computed, watchEffect } from 'vue'
import { useRouter } from 'vue-router'
import TracksView from './TracksView.vue'
import EnrolmentsView from './EnrolmentsView.vue'
const props = defineProps({ lnd: Object, section: { type: String, default: '' }, tabs: { type: Array, default: () => [] } })
const router = useRouter()
const current = computed(() => (props.tabs.some((t) => t.section === props.section) ? props.section : ''))
watchEffect(() => { if (!current.value && props.tabs.length) router.replace(`/lnd/${props.tabs[0].section}`) })
const TAB_ICON = { tracks: 'lucide-route', enrolments: 'lucide-user-check' }
</script>
<template>
  <div class="flex h-full flex-col" data-testid="lnd-page">
    <header class="flex h-[52px] shrink-0 items-center gap-3 border-b bg-surface-base px-5">
      <h1 class="text-lg font-medium text-ink-gray-9" data-testid="lnd-title">L&amp;D</h1>
    </header>
    <nav class="flex shrink-0 gap-1 border-b bg-surface-base px-5" data-testid="lnd-tabs">
      <router-link v-for="t in tabs" :key="t.section" :to="`/lnd/${t.section}`" :data-testid="`lnd-tab-${t.section}`"
        class="-mb-px flex h-10 items-center gap-1.5 border-b-2 px-3 text-base transition-colors"
        :class="current === t.section ? 'border-ink-gray-9 font-medium text-ink-gray-9' : 'border-transparent text-ink-gray-6 hover:text-ink-gray-8'">
        <span :class="TAB_ICON[t.section]" class="size-4" />{{ t.label }}
      </router-link>
    </nav>
    <div class="dms-scroll min-h-0 flex-1 overflow-y-auto">
      <TracksView v-if="current === 'tracks'" :lnd="lnd" />
      <EnrolmentsView v-else-if="current === 'enrolments'" :lnd="lnd" />
      <div v-else-if="!tabs.length" class="p-8 text-base text-ink-gray-6">No L&amp;D screens are switched on for you.</div>
    </div>
  </div>
</template>
