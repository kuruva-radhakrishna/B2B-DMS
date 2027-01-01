<script setup>
// Exceptions page (Admin): "Mark as solved" (31 Dec 2026). Says what happens when the exception is closed, offers the
// choice where there is one (a client taken out of the Pool), and asks for a note. The rules are the website's own
// (services/exceptions.js): `solve({ note, choice })` does the work and throws a message when it can't be done.
import { ref, watch, computed } from 'vue'
import { Dialog, Button, FormControl } from 'frappe-ui'

const props = defineProps({
  exception: { type: Object, default: null }, // the row: { type, text, record }
  info: { type: Object, default: () => ({}) }, // { effect, choices: [{ value, label, hint }] }
  solve: { type: Function, required: true },
})
const open = defineModel('open', { default: false })
const note = ref(''); const choice = ref(''); const error = ref(''); const busy = ref(false)
const choices = computed(() => props.info?.choices || [])
watch(open, (v) => { if (v) { note.value = ''; choice.value = ''; error.value = '' } }, { immediate: true })
async function save() {
  if (busy.value) return
  if (choices.value.length && !choice.value) { error.value = 'Choose what happens to this client.'; return }
  if (!note.value.trim()) { error.value = 'Write a short note: what was found or done.'; return }
  busy.value = true; error.value = ''
  try { await props.solve({ note: note.value.trim(), choice: choice.value }); open.value = false } catch (e) { error.value = e.message } finally { busy.value = false }
}
</script>
<template>
  <Dialog v-model:open="open" title="Mark as solved" size="lg">
    <div v-if="exception" class="space-y-4 text-base" data-testid="solve-exception">
      <div class="rounded-6 bg-surface-gray-1 px-3 py-2">
        <div class="font-medium text-ink-gray-9">{{ exception.type }}</div>
        <div class="mt-0.5 text-sm text-ink-gray-7">{{ exception.text }}</div>
      </div>
      <div v-if="choices.length" class="grid gap-1.5" role="radiogroup" aria-label="What happens to this client">
        <label v-for="c in choices" :key="c.value" class="flex cursor-pointer items-start gap-2.5 rounded-6 border px-3 py-2 hover:bg-surface-gray-1" :class="choice === c.value ? 'border-outline-gray-4 bg-surface-gray-1' : 'border-outline-gray-2'" :data-testid="`solve-${c.value}`">
          <input v-model="choice" type="radio" name="solve-choice" :value="c.value" class="mt-1" />
          <span><span class="block text-ink-gray-9">{{ c.label }}</span><span class="block text-sm text-ink-gray-6">{{ c.hint }}</span></span>
        </label>
      </div>
      <p v-if="info?.effect" class="text-ink-gray-7" data-testid="solve-effect">{{ info.effect }}</p>
      <div>
        <label class="mb-1 block text-sm text-ink-gray-7">Note <span class="text-ink-red-5">*</span></label>
        <FormControl v-model="note" type="textarea" :rows="3" placeholder="What was found or done" data-testid="solve-note" />
      </div>
      <p v-if="error" class="text-sm text-ink-red-7" data-testid="solve-error">{{ error }}</p>
    </div>
    <template #actions>
      <div class="flex justify-end gap-2">
        <Button label="Cancel" @click="open = false" />
        <Button variant="solid" label="Mark as solved" :loading="busy" data-testid="solve-save" @click="save" />
      </div>
    </template>
  </Dialog>
</template>
