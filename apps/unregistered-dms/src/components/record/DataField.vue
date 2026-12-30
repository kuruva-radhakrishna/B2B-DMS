<script setup>
// Renders one Data-tab field by type (X02 DATA_TAB_FIELDS). Card numbers are masked except last 4 (D03 §16).
// Secret IDs (PAN, ARN, passport, account numbers... core-ui/clients/secret.js, 29 Dec 2026) show "••••••234F"; a click
// opens the box EMPTY for a new value (the saved one is never shown) and leaving it empty keeps the saved value.
import { ref, computed } from 'vue'
import { maskCard, maskId } from '@/utils/format'
import { isSecretField } from '@mh/core-ui/clients/secret.js'
import { socialHandle } from '@mh/core-ui/clients/social.js'
import SocialIcon from '@mh/core-ui/components/SocialIcon.vue'
import SelectMenu from '@mh/core-ui/components/SelectMenu.vue'
// PAN: verifiable shows a Verify icon inside the input; panState 'ok' locks it with a verified badge.
const props = defineProps({ field: Object, disabled: Boolean, error: String, compact: Boolean, options: Array, verifiable: Boolean, panState: String })
const emit = defineEmits(['verify', 'pan-input'])
const model = defineModel()
const focused = ref(false)
const opts = computed(() => props.options || props.field.options || [])
const base = 'w-full rounded-4 border-outline-gray-2 bg-surface-base py-1.5 text-base text-ink-gray-8 placeholder-ink-gray-4 focus:border-outline-gray-4 focus:ring-0 disabled:bg-surface-gray-1 disabled:text-ink-gray-6'
const cls = computed(() => [base, props.error && '!border-outline-red-3', props.compact && '!py-1 !text-sm'])
// url (Social and website links): the saved link opens in a new tab; read-only, the short handle is the link
const handle = computed(() => (props.field.type === 'url' ? socialHandle(props.field.platform, model.value) : ''))
// secret IDs
const secret = computed(() => isSecretField(props.field))
const typed = ref('')
let saved = ''
const shown = computed(() => (focused.value ? typed.value : props.field.type === 'card' ? maskCard(model.value) : maskId(model.value)))
const clean = (v) => (props.field.type === 'card' ? v.replace(/\D/g, '').slice(0, 16) : props.field.type === 'pan' ? v.toUpperCase().slice(0, 10) : v)
function secretFocus() { saved = model.value ?? ''; typed.value = ''; focused.value = true }
function secretInput(e) {
  typed.value = clean(e.target.value)
  if (e.target.value !== typed.value) e.target.value = typed.value
  model.value = typed.value || saved // emptied again = keep the saved value
  if (props.field.type === 'pan') emit('pan-input')
}
function secretBlur() { focused.value = false; typed.value = '' }
</script>
<template>
  <div>
    <label v-if="!compact" class="mb-1 flex items-center gap-1.5 text-sm text-ink-gray-6"><SocialIcon v-if="field.type === 'url'" :platform="field.platform" class="size-3.5 text-ink-gray-5" />{{ field.label }}<span v-if="field.required" class="text-ink-red-5"> *</span></label>
    <template v-if="field.type === 'url'">
      <a v-if="disabled && model" :href="model" target="_blank" rel="noopener noreferrer" class="flex h-[34px] items-center gap-1 text-base text-ink-gray-9 underline decoration-outline-gray-3 underline-offset-2 hover:decoration-ink-gray-6" :data-testid="`social-link-${field.platform}`">{{ handle || model }}<span class="lucide-external-link size-3.5 text-ink-gray-5" /></a>
      <p v-else-if="disabled" class="flex h-[34px] items-center text-base text-ink-gray-4">—</p>
      <div v-else class="relative">
        <input v-model="model" inputmode="url" autocomplete="off" spellcheck="false" :placeholder="field.placeholder" :class="[cls, handle && 'pr-8']" :data-testid="`social-${field.platform}`" />
        <a v-if="handle" :href="model" target="_blank" rel="noopener noreferrer" class="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-4 text-ink-gray-5 hover:bg-surface-gray-2 hover:text-ink-gray-8" :title="`Open ${handle}`" :aria-label="`Open ${handle} in a new tab`"><span class="lucide-external-link size-3.5" /></a>
      </div>
    </template>
    <SelectMenu v-else-if="field.type === 'select'" v-model="model" :options="opts" :disabled="disabled" :error="!!error" :compact="compact" placeholder="Select" />
    <textarea v-else-if="field.type === 'textarea'" v-model="model" :disabled="disabled" rows="2" :class="cls" />
    <label v-else-if="field.type === 'check'" class="flex h-[34px] items-center gap-2 text-base"><input v-model="model" type="checkbox" :disabled="disabled" class="rounded-1" /> Yes</label>
    <div v-else-if="field.type === 'pan'" class="relative">
      <input :value="shown" :disabled="disabled || panState === 'ok'" :class="[cls, 'uppercase tabular', verifiable && '!pr-9']" maxlength="10"
        :placeholder="focused && model ? 'Type the new PAN' : 'AAAAA9999A'" autocomplete="off" data-secret
        @focus="secretFocus" @blur="secretBlur" @input="secretInput" />
      <span v-if="panState === 'ok'" class="lucide-badge-check absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-green-6" title="Verified on the Transaction Platform" />
      <button v-else-if="verifiable && !disabled" type="button" aria-label="Verify PAN"
        class="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-4 text-ink-gray-6 hover:bg-surface-gray-3 hover:text-ink-gray-9"
        title="Verify PAN on the Transaction Platform" @click="emit('verify')"><span class="lucide-shield-check size-4" /></button>
    </div>
    <input v-else-if="secret" :value="shown" :disabled="disabled" :class="[cls, 'tabular']" autocomplete="off" data-secret
      :placeholder="focused && model ? 'Type the new value' : field.type === 'card' ? 'Card number' : field.placeholder"
      @focus="secretFocus" @blur="secretBlur" @input="secretInput" />
    <input v-else v-model="model" :disabled="disabled" :class="[cls, ['date', 'time', 'month'].includes(field.type) && !model && '!text-ink-gray-4']"
      :type="{ date: 'date', time: 'time', number: 'tel', currency: 'number', email: 'email', month: 'month' }[field.type] || 'text'"
      :min="field.type === 'currency' ? 1 : undefined" />
    <p v-if="error" class="mt-1 text-xs text-ink-red-7">{{ error }}</p>
    <p v-else-if="field.type === 'pan' && panState === 'ok'" class="mt-1 text-xs text-ink-green-7">Verified on the Transaction Platform</p>
    <p v-else-if="field.type === 'pan' && panState === 'nomatch'" class="mt-1 text-xs text-ink-red-7">No match found</p>
  </div>
</template>
