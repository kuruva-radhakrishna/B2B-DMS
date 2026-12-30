<script setup>
// A product update list's people (product owner, 28 Dec 2026; was the L&D "Product updates" screen): subscribed,
// unsubscribed, can receive and skipped with why. Read only: opt-ins and opt-outs are recorded from the record's Broadcast lists panel.
// data: productSubscribers() of ./service.js. A name opens the record only when it is one of the viewer's clients.
import { fmtDate } from '../format.js'
import LndPill from '../lnd/LndPill.vue'
const props = defineProps({ data: { type: Object, required: true }, users: { type: Array, default: () => [] } })
defineEmits(['open'])
const nameOf = (id) => props.users.find((u) => u.id === id)?.name || 'System'
</script>
<template>
  <div class="px-5 py-3" data-testid="bc-product-subscribers">
    <div class="flex flex-wrap gap-x-8 gap-y-2" data-testid="bc-product-counts">
      <div><span class="block text-2xl font-semibold tabular text-ink-gray-9">{{ data.counts.subscribed }}</span><span class="text-sm text-ink-gray-6">Subscribed</span></div>
      <div><span class="block text-2xl font-semibold tabular text-ink-gray-9">{{ data.counts.unsubscribed }}</span><span class="text-sm text-ink-gray-6">Unsubscribed</span></div>
      <div><span class="block text-2xl font-semibold tabular text-ink-gray-9">{{ data.counts.canReceive }}</span><span class="text-sm text-ink-gray-6">Can receive</span></div>
      <div>
        <span class="block text-2xl font-semibold tabular text-ink-gray-9">{{ data.counts.skipped.reduce((n, x) => n + x.n, 0) }}</span>
        <span class="text-sm text-ink-gray-6">Skipped<template v-if="data.counts.skipped.length">: {{ data.counts.skipped.map((x) => `${x.n} ${x.why.toLowerCase()}`).join(', ') }}</template></span>
      </div>
    </div>
    <div class="mt-3 overflow-x-auto">
      <table v-if="data.rows.length" class="w-full min-w-[720px] text-sm">
        <thead class="text-left text-ink-gray-5"><tr class="border-b"><th class="py-1.5 font-normal">Person</th><th class="font-normal">Status</th><th class="font-normal">Can receive</th><th class="font-normal">Source</th><th class="font-normal">Date</th><th class="font-normal">Recorded by</th></tr></thead>
        <tbody>
          <tr v-for="r in data.rows" :key="r.id" class="border-b" data-testid="bc-product-row">
            <td class="py-1.5"><button v-if="r.mine" type="button" class="text-ink-gray-9 hover:underline" @click="$emit('open', r.clientId)">{{ r.name }}</button><span v-else class="text-ink-gray-9">{{ r.name }}</span> <span class="tabular text-ink-gray-5">· {{ r.clientCode }}</span></td>
            <td><LndPill :text="r.status" :tone="r.status === 'Subscribed' ? 'green' : 'gray'" /></td>
            <td><span v-if="r.canReceive" class="text-ink-gray-8">Yes</span><span v-else-if="r.why" class="text-ink-amber-8">Skipped: {{ r.why.toLowerCase() }}</span><span v-else class="text-ink-gray-4">-</span></td>
            <td>{{ r.source }}<template v-if="r.callId"> ({{ r.callId }})</template></td>
            <td>{{ r.at ? fmtDate(r.at) : '-' }}</td>
            <td>{{ nameOf(r.by) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="py-8 text-center text-ink-gray-5">Nobody has opted in to this product yet.</p>
    </div>
  </div>
</template>
