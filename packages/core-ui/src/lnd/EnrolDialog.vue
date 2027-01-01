<script setup>
// Enrol people on a published track (B2B_08 §6.3). Shows the people the signed-in user may enrol, who would be skipped and why,
// and the first message. One action enrols at most the batch limit (200).
import { ref, computed, watch } from 'vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
const props = defineProps({ lnd: Object, open: Boolean, trackId: String })
const emit = defineEmits(['update:open', 'done'])
const L = props.lnd
const q = ref(''); const picked = ref(new Set()); const result = ref(null)
const track = computed(() => L.trackById(props.trackId))
const rows = computed(() => (props.open && track.value ? L.candidates(track.value, q.value) : []))
const okRows = computed(() => rows.value.filter((r) => !r.reason))
watch(() => props.open, (o) => { if (o) { q.value = ''; picked.value = new Set(); result.value = null } })
const toggle = (id) => { const s = new Set(picked.value); s.has(id) ? s.delete(id) : s.add(id); picked.value = s }
const allOn = computed(() => okRows.value.length > 0 && okRows.value.every((r) => picked.value.has(r.id)))
const toggleAll = () => { picked.value = allOn.value ? new Set() : new Set(okRows.value.map((r) => r.id)) }
const skipReasons = computed(() => { const m = {}; for (const r of rows.value) if (r.reason) m[r.reason] = (m[r.reason] || 0) + 1; return Object.entries(m) })
const first = computed(() => {
  const s = track.value ? L.stepsOf(track.value, track.value.version)[0] : null; if (!s) return ''
  const c = L.cfgOf(s) // the step's own buttons and reminder (product owner 29 Dec 2026)
  return `Welcome to ${track.value.title}. Step 1: ${s.title}${Number(s.delayDays) ? ` (sent after ${s.delayDays} days)` : ''}.${c.quick.length ? ` Buttons: ${c.quick.join(' / ')}.` : ''}${c.remOn ? ` A reminder follows ${c.remDays} days later if nothing comes back.` : ''}`
})
function go() {
  try { result.value = L.enrol(props.trackId, [...picked.value]); toast.success(`${result.value.enrolled.length} enrolled${result.value.skipped.length ? `, ${result.value.skipped.length} skipped` : ''}`); picked.value = new Set(); emit('done', result.value) } catch (e) { toast.error(e.message) }
}
</script>
<template>
  <Dialog :model-value="open" :title="`Enrol people: ${track?.title || ''}`" size="3xl" @update:model-value="emit('update:open', $event)">
    <div class="space-y-3" data-testid="enrol-dialog">
      <FormControl v-model="q" placeholder="Search by name, mobile or ID" data-testid="enrol-search" />
      <div class="max-h-72 overflow-y-auto rounded-4 border">
        <table class="w-full text-sm">
          <thead class="sticky top-0 bg-surface-gray-1 text-left text-ink-gray-5"><tr><th class="w-8 py-1.5 pl-3"><input type="checkbox" class="rounded-4" :checked="allOn" @change="toggleAll" /></th><th class="font-normal">Name</th><th class="font-normal">Status</th><th class="font-normal">Assigned to</th><th class="font-normal">Eligible</th></tr></thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id" class="border-t" :class="r.reason && 'text-ink-gray-5'" data-testid="enrol-row">
              <td class="py-1.5 pl-3"><input type="checkbox" class="rounded-4" :disabled="!!r.reason" :checked="picked.has(r.id)" @change="toggle(r.id)" /></td>
              <td>{{ r.name }}</td><td>{{ r.status }}</td><td>{{ r.owner }}</td><td>{{ r.reason || 'Yes' }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!rows.length" class="p-6 text-center text-ink-gray-5">Nobody found.</p>
      </div>
      <div class="flex flex-wrap items-center gap-x-4 text-sm text-ink-gray-6">
        <span><b>{{ picked.size }}</b> selected of {{ okRows.length }} eligible (max {{ L.settings().batchMax }} per action)</span>
        <span v-for="[why, n] in skipReasons" :key="why" class="text-ink-gray-5">{{ n }} skipped: {{ why }}</span>
      </div>
      <p v-if="first" class="rounded-4 bg-surface-gray-1 p-2 text-sm text-ink-gray-7">First message: {{ first }}</p>
      <p class="text-xs text-ink-gray-5">Never Pool records or Junk; never people without a ticked WhatsApp number or who opted out; one number per person.</p>
    </div>
    <template #actions><div class="flex justify-end gap-2"><Button label="Close" @click="emit('update:open', false)" /><Button variant="solid" :label="`Enrol ${picked.size || ''}`" :disabled="!picked.size" data-testid="enrol-go" @click="go" /></div></template>
  </Dialog>
</template>
