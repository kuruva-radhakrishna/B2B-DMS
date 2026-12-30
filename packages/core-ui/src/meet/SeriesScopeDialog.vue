<script setup>
// product owner 28 Dec 2026: recurring 1-Many meets - "This session" or "This and all upcoming sessions" before a change.
import { ref, watch } from 'vue'
import { Dialog, Button } from 'frappe-ui'

defineProps({ title: { type: String, required: true } })
const emit = defineEmits(['choose'])
const open = defineModel('open', { default: false })
const scope = ref('this')
watch(open, (v) => { if (v) scope.value = 'this' })
function go() { open.value = false; emit('choose', scope.value) }
</script>
<template>
  <Dialog v-model:open="open" :title="title" size="sm">
    <div class="space-y-2 text-base text-ink-gray-8" role="radiogroup" aria-label="Which sessions" data-testid="series-scope">
      <label class="flex items-center gap-2"><input v-model="scope" type="radio" value="this" data-testid="scope-this" />This session</label>
      <label class="flex items-center gap-2"><input v-model="scope" type="radio" value="following" data-testid="scope-following" />This and all upcoming sessions</label>
      <p class="text-sm text-ink-gray-6">Upcoming means not started. Ended and live sessions are never changed.</p>
    </div>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button label="Cancel" @click="open = false" />
        <Button variant="solid" label="Continue" data-testid="scope-continue" @click="go" />
      </div>
    </template>
  </Dialog>
</template>
