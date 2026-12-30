<script setup>
// BO-UC 5: "Requested By" popup. `await ask()` gives { requestedByName, requestedByEmail }, or null when cancelled.
import { ref } from 'vue'
import { Dialog, Button, FormControl } from 'frappe-ui'
import { requestedByErrors } from './rules.js'
import './errors.css'

const form = ref(null); const err = ref({})
let done = null
function finish(value) { form.value = null; done?.(value); done = null }
function ask() {
  done?.(null)
  form.value = { name: '', email: '' }; err.value = {}
  return new Promise((resolve) => { done = resolve })
}
function save() {
  err.value = requestedByErrors(form.value)
  if (!Object.keys(err.value).length) finish({ requestedByName: form.value.name.trim(), requestedByEmail: form.value.email.trim() })
}
defineExpose({ ask })
</script>

<template>
  <Dialog :model-value="!!form" title="Requested By" size="md" @update:model-value="(v) => { if (!v && form) finish(null) }">
    <form v-if="form" class="space-y-3" data-testid="requested-by" @submit.prevent="save">
      <p class="text-sm text-ink-gray-6">Who asked for this change?</p>
      <div :class="err.name && 'um-err'"><FormControl v-model="form.name" label="Requested By Name" required :error="err.name" data-testid="requested-by-name" /></div>
      <div :class="err.email && 'um-err'"><FormControl v-model="form.email" label="Email ID" required :error="err.email" data-testid="requested-by-email" /></div>
      <button type="submit" class="sr-only" tabindex="-1">Save</button>
    </form>
    <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="finish(null)" /><Button variant="solid" label="Save" data-testid="requested-by-save" @click="save" /></div></template>
  </Dialog>
</template>
