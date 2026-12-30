<script setup>
// Cancel a bulk meet (product owner, 10 Dec 2026): one confirmation. "Send the cancellation notification to each IS involved"
// is ticked: every IS with interested or registered clients is told once, with the names of the registered people to call.
// The meet then leaves every list; only Events → Bulk Meet → Cancelled keeps it. Scheduled messages not yet sent are skipped.
import { computed, ref, watch } from 'vue'
import { Dialog, Button, toast } from 'frappe-ui'
import { cancelBulkMeet } from '@/services/meetings'
import { meetWhen } from '@mh/core-ui/meet/rules.js'
import { isUpcomingSession } from '@mh/core-ui/meet/recurrence.js'

const props = defineProps({ meet: { type: Object, required: true } })
const open = defineModel('open', { default: false })
const notifyIs = ref(true); const busy = ref(false); const error = ref('')
// product owner 28 Dec 2026: a recurring meet asks "This session" or "This and all upcoming sessions"
const scope = ref('this')
const series = computed(() => !!props.meet.seriesId && isUpcomingSession(props.meet))
watch(open, (v) => { if (v) { notifyIs.value = true; error.value = ''; scope.value = 'this' } })
async function confirm() {
  error.value = ''; busy.value = true
  const r = await cancelBulkMeet(props.meet.meetId, '', { send: false, notifyIs: notifyIs.value }, series.value ? scope.value : 'this')
  busy.value = false
  if (!r.ok) { error.value = r.message; return }
  open.value = false
  toast.success(notifyIs.value ? 'Meet cancelled. Each RM involved is told.' : 'Meet cancelled.')
}
</script>
<template>
  <Dialog v-model:open="open" title="Cancel bulk meet" size="lg">
    <div class="space-y-3 text-base" data-testid="cancel-meet">
      <p class="text-ink-gray-8">Are you sure you want to cancel <span class="font-medium">{{ meet.topic }}</span> on {{ meetWhen(meet.start) }}?</p>
      <div v-if="series" class="space-y-1 text-sm text-ink-gray-8" role="radiogroup" aria-label="Which sessions" data-testid="cancel-scope">
        <label class="flex items-center gap-2"><input v-model="scope" type="radio" value="this" data-testid="cancel-scope-this" />This session</label>
        <label class="flex items-center gap-2"><input v-model="scope" type="radio" value="following" data-testid="cancel-scope-following" />This and all upcoming sessions</label>
      </div>
      <label class="flex items-start gap-2 text-sm text-ink-gray-8">
        <input v-model="notifyIs" type="checkbox" class="mt-0.5" data-testid="cancel-notify-is" />
        <span>Send the cancellation notification to each RM involved in this meet</span>
      </label>
      <p v-if="error" class="text-sm text-ink-red-7" role="alert">{{ error }}</p>
    </div>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button label="Keep the meet" @click="open = false" />
        <Button variant="solid" theme="red" label="Cancel the meet" :loading="busy" data-testid="meet-cancel-confirm" @click="confirm" />
      </div>
    </template>
  </Dialog>
</template>
