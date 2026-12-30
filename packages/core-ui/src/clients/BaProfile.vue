<script setup>
// The Data tab's "Profile" section, used by both websites. Edits a draft; "Save Profile" hands it to the app, which
// writes it to the record and logs the activity. Saves at once (no approval), like the other record detail fields.
import { ref, computed, watch } from 'vue'
import { Button } from 'frappe-ui'
import { profileDraft, BA_PROFILES, RATINGS, PRACTICE_TYPES, CLIENT_SEGMENTS, REGISTERED_BROKERS, INSURANCE_TYPES, PITCH_GAPS, REQUESTED_ACTIONS, PAIN_POINTS, MATRIX_FIELDS } from './baProfile.js'

const props = defineProps({ client: Object, disabled: Boolean })
const emit = defineEmits(['save'])
const draft = ref(profileDraft(props.client))
const saved = computed(() => JSON.stringify(profileDraft(props.client)))
const dirty = computed(() => JSON.stringify(draft.value) !== saved.value)
const reset = () => { draft.value = profileDraft(props.client) }
// follow changes made elsewhere, unless this person is in the middle of editing
watch(saved, (now, was) => { if (JSON.stringify(draft.value) === was) reset() })
watch(() => props.client.id, reset)

/** Multi-choice: keep the fixed choice order, so ticking and unticking is not seen as a change. */
function toggle(obj, key, all, value) {
  const s = new Set(obj[key])
  s.has(value) ? s.delete(value) : s.add(value)
  obj[key] = all.filter((x) => s.has(x))
}
function save() { emit('save', JSON.parse(JSON.stringify(draft.value))); reset() }

const input = 'w-full rounded-4 border-outline-gray-2 bg-surface-base py-1.5 text-base text-ink-gray-8 placeholder-ink-gray-4 focus:border-outline-gray-4 focus:ring-0 disabled:bg-surface-gray-1 disabled:text-ink-gray-6'
const chip = (on) => ['h-7 rounded-4 border px-2.5 text-sm transition disabled:cursor-default', on ? 'border-transparent bg-surface-gray-7 font-medium text-white' : 'border-outline-gray-2 text-ink-gray-7 enabled:hover:bg-surface-gray-2 disabled:text-ink-gray-5']
const chipGroups = [['pitchGaps', 'Product Gaps / Pitch Focus', PITCH_GAPS], ['requestedActions', 'Requested / Next Actions', REQUESTED_ACTIONS]]
</script>
<template>
  <div class="space-y-4" data-testid="ba-profile">
    <div>
      <div class="mb-2 text-sm text-ink-gray-6">Profile / Profession</div>
      <div class="grid grid-cols-1 gap-x-4 gap-y-2.5 min-[480px]:grid-cols-2 sm:grid-cols-3">
        <label v-for="p in BA_PROFILES" :key="p" class="flex items-center gap-2 text-sm text-ink-gray-7">
          <input type="checkbox" class="rounded-1" :disabled="disabled" :checked="draft.profiles.includes(p)" @change="toggle(draft, 'profiles', BA_PROFILES, p)" />{{ p }}
        </label>
      </div>
    </div>

    <div class="space-y-3 border-t pt-4">
      <div class="text-base font-medium text-ink-gray-8">Practice Scale &amp; Priority</div>
      <div class="grid grid-cols-1 gap-x-4 gap-y-3 min-[480px]:grid-cols-2 sm:grid-cols-3">
        <label class="block"><span class="mb-1 block text-sm text-ink-gray-6">Priority / Rating</span>
          <select v-model="draft.rating" :disabled="disabled" :class="input"><option value="">Select Rating</option><option v-for="r in RATINGS" :key="r" :value="r">{{ r }} Star</option></select></label>
        <label class="block"><span class="mb-1 block text-sm text-ink-gray-6">Experience (Yrs / Mos)</span>
          <input v-model="draft.baProfile.yearsExp" :disabled="disabled" :class="input" placeholder="e.g. 5 Years / Not BA" /></label>
        <label class="block"><span class="mb-1 block text-sm text-ink-gray-6">Practice Type</span>
          <select v-model="draft.baProfile.practiceType" :disabled="disabled" :class="input"><option value="">Select Practice Type</option><option v-for="o in PRACTICE_TYPES" :key="o">{{ o }}</option></select></label>
        <label class="block"><span class="mb-1 block text-sm text-ink-gray-6">Existing Practice AUM</span>
          <input v-model="draft.baProfile.practiceAum" :disabled="disabled" :class="input" placeholder="e.g. ₹5 Cr / ₹60 Lakh" /></label>
        <label class="block"><span class="mb-1 block text-sm text-ink-gray-6">No. of Clients</span>
          <input v-model="draft.baProfile.clientCount" type="number" min="0" :disabled="disabled" :class="input" placeholder="e.g. 300" /></label>
      </div>
      <div>
        <div class="mb-1 text-sm text-ink-gray-6">Client Segment</div>
        <div class="flex flex-wrap gap-1.5">
          <button v-for="o in CLIENT_SEGMENTS" :key="o" type="button" :disabled="disabled" :aria-pressed="draft.baProfile.clientSegments.includes(o)" :class="chip(draft.baProfile.clientSegments.includes(o))" @click="toggle(draft.baProfile, 'clientSegments', CLIENT_SEGMENTS, o)">{{ o }}</button>
        </div>
      </div>
    </div>

    <div class="space-y-3 border-t pt-4">
      <div class="text-base font-medium text-ink-gray-8">Current Product &amp; Channel Matrix (Client vs Personal)</div>
      <div class="grid grid-cols-1 gap-x-4 gap-y-3 min-[480px]:grid-cols-2 sm:grid-cols-3">
        <label v-for="[key, label, options] in MATRIX_FIELDS" :key="key" class="block"><span class="mb-1 block text-sm text-ink-gray-6">{{ label }}</span>
          <select v-model="draft.baProfile[key]" :disabled="disabled" :class="input"><option value="">Select</option><option v-for="o in options" :key="o">{{ o }}</option></select></label>
        <div>
          <div class="mb-1 text-sm text-ink-gray-6">Insurance</div>
          <div class="flex h-[34px] items-center gap-1.5">
            <button v-for="o in INSURANCE_TYPES" :key="o" type="button" :disabled="disabled" :aria-pressed="draft.baProfile.insuranceTypes.includes(o)" :class="chip(draft.baProfile.insuranceTypes.includes(o))" @click="toggle(draft.baProfile, 'insuranceTypes', INSURANCE_TYPES, o)">{{ o }}</button>
          </div>
        </div>
      </div>
      <div>
        <div class="mb-1 text-sm text-ink-gray-6">Registered Broker(s) / Platforms</div>
        <div class="flex flex-wrap gap-1.5">
          <button v-for="o in REGISTERED_BROKERS" :key="o" type="button" :disabled="disabled" :aria-pressed="draft.baProfile.brokers.includes(o)" :class="chip(draft.baProfile.brokers.includes(o))" @click="toggle(draft.baProfile, 'brokers', REGISTERED_BROKERS, o)">{{ o }}</button>
        </div>
      </div>
    </div>

    <div class="space-y-3 border-t pt-4">
      <div class="text-base font-medium text-ink-gray-8">Meeting Discovery &amp; Actionable Insights</div>
      <div v-for="[key, label, all] in chipGroups" :key="key">
        <div class="mb-1 text-sm text-ink-gray-6">{{ label }}</div>
        <div class="flex flex-wrap gap-1.5">
          <button v-for="o in all" :key="o" type="button" :disabled="disabled" :aria-pressed="draft.baProfile[key].includes(o)" :class="chip(draft.baProfile[key].includes(o))" @click="toggle(draft.baProfile, key, all, o)">{{ o }}</button>
        </div>
      </div>
      <div class="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-3">
        <label class="block"><span class="mb-1 block text-sm text-ink-gray-6">Current Broker Pain Point</span>
          <select v-model="draft.baProfile.brokerPainPoint" :disabled="disabled" :class="input"><option value="">Select</option><option v-for="o in PAIN_POINTS" :key="o">{{ o }}</option></select></label>
        <label class="block sm:col-span-2"><span class="mb-1 block text-sm text-ink-gray-6">Meeting Remarks / Discovery Notes</span>
          <textarea v-model="draft.baProfile.remarks" rows="2" :disabled="disabled" :class="input" placeholder="Summary of current business, client base, product gaps, and next steps..." /></label>
      </div>
    </div>

    <div v-if="!disabled && dirty" class="flex justify-end gap-2">
      <Button variant="ghost" label="Discard" data-testid="profile-discard" @click="reset" />
      <Button variant="solid" label="Save Profile" data-testid="profile-save" @click="save" />
    </div>
  </div>
</template>
