<script setup>
// "Record opt-out" for a product update list (product owner, 28-29 Dec 2026: product updates live in Broadcasts). One
// dialog for both ways in: the right panel's "Opt out" on a product list (product fixed), and on phones, which have no
// right panel, the record header's "⋯ > Opt out of product updates…" (the person picks the product). Recorded from the
// connected call in which the person asked; the L&D service checks who may record it. History is never deleted.
import { ref, computed, watch } from 'vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import { fmtDateTime } from '../format.js'

const props = defineProps({ lnd: Object, clientId: String, product: { type: String, default: '' } })
const open = defineModel('open', { type: Boolean, default: false })
const pick = ref({ product: '', callId: '' })
const subscribed = computed(() => props.lnd.subsOf(props.clientId).filter((s) => s.status === 'Subscribed').map((s) => s.product))
const calls = computed(() => props.lnd.connectedCalls(props.clientId))
const callOptions = computed(() => [{ label: 'Choose the connected call…', value: '' }, ...calls.value.map((c) => ({ label: `${fmtDateTime(c.at)} · ${c.subStatus || 'Connected'} (${c.id})`, value: c.id }))])
watch(open, (v) => { if (v) pick.value = { product: props.product || subscribed.value[0] || '', callId: calls.value[0]?.id || '' } })
function save() {
  try { props.lnd.unsubscribe(props.clientId, pick.value.product, { source: 'Call', callId: pick.value.callId }); open.value = false; toast.success('Opt-out recorded') } catch (e) { toast.error(e.message) }
}
</script>
<template>
  <Dialog v-model:open="open" :title="product ? `Record opt-out: ${product}` : 'Opt out of product updates'" size="md">
    <div class="space-y-3" data-testid="product-optout">
      <FormControl v-if="!product" v-model="pick.product" label="Product" type="select" :options="subscribed.map((p) => ({ label: p, value: p }))" data-testid="optout-product" />
      <FormControl v-model="pick.callId" label="Connected call in which the person asked" type="select" :options="callOptions" data-testid="sub-call" />
      <p v-if="!calls.length" class="text-xs text-ink-gray-5">An opt-out is recorded from a connected call with this person.</p>
    </div>
    <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="open = false" /><Button variant="solid" label="Save" :disabled="!pick.callId || !pick.product" data-testid="sub-save" @click="save" /></div></template>
  </Dialog>
</template>
