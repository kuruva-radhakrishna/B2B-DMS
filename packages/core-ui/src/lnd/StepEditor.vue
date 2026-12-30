<script setup>
// Add / edit a track step (product owner 29 Dec 2026: "end to end, without misses"). Left: everything the step is and
// sends - kind, content, the words the person reads, when it goes, its buttons, its reminder, what happens after, test and
// session settings. Right: every WhatsApp message the step can send, live, exactly as the person will read it (sample
// name). The rules and the words are the same ones the sending job uses (rules.js KIND_INFO / stepCfg, messages.js).
import { ref, computed, watch } from 'vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import { STEP_KINDS, KIND_INFO, NOT_PASSED_MODES, REPLY_MORE, REPLY_HELP, OWN_TESTS, isScored, stepCfg } from './rules.js'
import { dateTime } from './messages.js'
import WaBubble from './WaBubble.vue'

const props = defineProps({ lnd: Object, track: Object, step: { type: Object, default: null }, index: { type: Number, default: 0 } })
const open = defineModel('open', { type: Boolean, default: false })
const emit = defineEmits(['saved'])
const L = props.lnd
const f = ref(blank('Document'))

function blank(kind, keep = {}) {
  const c = stepCfg({ kind }, L.settings())
  return {
    kind, title: keep.title || '', description: keep.description || '', itemId: '', url: '', meetId: '', delayDays: keep.delayDays ?? (props.index === 0 ? 0 : 2),
    buttons: { more: KIND_INFO[kind].more, help: true },
    reminder: { on: true, days: c.remDays, text: '', repeatDays: c.repeatDays, max: c.max },
    moreTimeDays: c.moreDays, passScore: '', attempts: 3, ifNotPassed: 'Retake', noShowLimit: c.noShowLimit, holdDays: c.holdDays,
  }
}
function fromStep(s) {
  const c = stepCfg(s, L.settings())
  return {
    ...blank(s.kind), ...s, url: s.url || '', meetId: s.meetId || '', description: s.description || '', itemId: s.itemId || '',
    buttons: { more: c.quick.includes(REPLY_MORE), help: c.quick.includes(REPLY_HELP) },
    reminder: { on: c.remOn, days: c.remDays, text: c.remText, repeatDays: c.repeatDays, max: c.max },
    moreTimeDays: c.moreDays, passScore: s.passScore ?? '', attempts: s.attempts ?? 3, ifNotPassed: s.ifNotPassed || 'Retake', noShowLimit: c.noShowLimit, holdDays: c.holdDays,
  }
}
watch(open, (v) => { if (v) f.value = props.step ? fromStep(props.step) : blank('Document') }, { immediate: true })

const info = computed(() => KIND_INFO[f.value.kind])
const src = computed(() => info.value.source)
function pickKind(k) {
  if (k === f.value.kind) return
  f.value = { ...blank(k, { title: f.value.title, description: f.value.description, delayDays: f.value.delayDays }) }
}
const choices = computed(() => L.stepChoices(f.value.kind).map((x) => ({ label: `${x.title} (v${x.version})`, value: x.id })))
const meets = computed(() => L.meetChoices().map((m) => ({ label: `${m.title}${m.series ? ' · series' : ''}${m.next ? ` · next ${dateTime(m.next)}` : ''}`, value: m.id })))
function pickItem(id) {
  f.value.itemId = id; const it = L.itemById(id)
  if (it && !f.value.title) f.value.title = it.title
  if (it?.kind === 'Test' && f.value.passScore === '') f.value.passScore = it.passScore ?? ''
}
function pickMeet(id) { f.value.meetId = id; const m = L.meetChoices().find((x) => x.id === id); if (m && !f.value.title) f.value.title = m.title }
const item = computed(() => (f.value.itemId ? L.itemById(f.value.itemId) : null))
const contentLabel = computed(() => ({ doc: 'Document (from the Document Repository)', link: 'Link (from the Document Repository)', quiz: f.value.kind === 'Mock Test' ? 'Mock test (from Quiz)' : 'Quiz (from Quiz)' }[src.value]))
const repoPath = computed(() => (src.value === 'quiz' ? '/quiz' : '/documents'))
const own = computed(() => OWN_TESTS.includes(f.value.kind))

// the live preview: the draft as a step, its place in the track, the step before it (for "at once when they tap Yes")
const n = computed(() => Math.max(props.track.steps.length + (props.step ? 0 : 1), props.index + 1))
const prev = computed(() => (props.index > 0 ? props.track.steps[props.index - 1] : null))
const story = computed(() => { try { return L.sampleStory(props.track, { ...f.value, title: f.value.title || 'Step title' }, props.index, n.value, prev.value) } catch { return [] } })
const remLeft = computed(() => 200 - (f.value.reminder.text || '').length)

// kept simple (product owner 29 Dec 2026: "too much reading"): buttons / reminder / attendance sit behind "Change", with a
// one-line summary; the preview shows one message at a time
const showMore = ref(false)
watch(open, (v) => { if (v) { showMore.value = false; shownKey.value = 'step' } })
const buttonsLine = computed(() => [info.value.done, f.value.buttons.more && REPLY_MORE, f.value.buttons.help && REPLY_HELP].filter(Boolean).map((b) => `"${b}"`).join(', ') || 'none')
const reminderLine = computed(() => {
  const r = f.value.reminder
  if (!r.on) return 'No reminder'
  const n = Number(r.max) || 1
  return n > 1 ? `${n} reminders: first after ${r.days} days, then every ${r.repeatDays} days` : `1 reminder, after ${r.days} days`
})
const kindOptions = STEP_KINDS.map((k) => ({ label: k, value: k }))
const TAB = { step: 'Message', reminder: 'Reminder', score: 'Asks score', pass: 'Passed', fail: 'Not passed', more: 'More time', help: 'Help' }
const shownKey = ref('step')
const shown = computed(() => story.value.find((m) => m.key === shownKey.value) || story.value[0])

function save() {
  try {
    const s = { ...f.value }
    const r = props.step ? L.updateStep(props.track.id, props.step.id, s) : L.addStep(props.track.id, s)
    toast.success(props.step ? 'Step saved' : 'Step added'); open.value = false; emit('saved', r)
  } catch (e) { toast.error(e.message) }
}
</script>
<template>
  <Dialog v-model:open="open" :title="step ? `Edit step ${index + 1}` : `Add step ${index + 1}`" size="5xl">
    <div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]" data-testid="step-form">
      <!-- the form -->
      <div class="space-y-4">
        <FormControl :model-value="f.kind" label="Kind of step" type="select" :options="kindOptions" data-testid="step-kind" @update:model-value="pickKind" />

        <div v-if="['doc', 'link', 'quiz'].includes(src)">
          <FormControl :model-value="f.itemId" :label="{ doc: 'Document', link: 'Link', quiz: f.kind }[src]" type="select" :options="[{ label: choices.length ? 'Choose…' : 'Nothing available yet', value: '' }, ...choices]" data-testid="step-item" @update:model-value="pickItem" />
          <router-link :to="repoPath" class="mt-1 inline-block text-xs text-ink-blue-7 hover:underline">+ Add new in {{ src === 'quiz' ? 'Quiz' : 'Document Repository' }}</router-link>
        </div>
        <FormControl v-else-if="src === 'url'" v-model="f.url" :label="f.kind === 'External Test' ? 'Test web address' : 'Web address'" placeholder="https://…" data-testid="step-url" />
        <div v-else-if="src === 'rm'" class="flex items-end gap-2 text-sm text-ink-gray-7">
          <FormControl v-model="f.holdDays" label="RM holds the session within" type="number" class="w-52" data-testid="step-hold-days" /><span class="pb-2">days</span>
        </div>
        <FormControl v-else :model-value="f.meetId" label="1-Many meet" type="select" :options="[{ label: meets.length ? 'Choose…' : 'No 1-Many meet coming up', value: '' }, ...meets]" data-testid="step-meet" @update:model-value="pickMeet" />

        <FormControl v-model="f.title" label="Step title" required placeholder="e.g. Chapter 1: Mutual Fund Basics" data-testid="step-title" />
        <FormControl v-model="f.description" label="Description (optional)" type="textarea" :rows="2" data-testid="step-description" />

        <div class="flex flex-wrap items-end gap-x-6 gap-y-3">
          <div class="flex items-end gap-2 text-sm text-ink-gray-7">
            <FormControl v-model="f.delayDays" :label="index === 0 ? 'Send after enrolment' : `Send after step ${index}`" type="number" class="w-36" data-testid="step-delay" /><span class="pb-2">days</span>
          </div>
          <template v-if="isScored(f.kind)">
            <FormControl v-model="f.passScore" label="Pass score %" type="number" required class="w-28" data-testid="step-pass" />
            <FormControl v-if="f.kind === 'External Test'" v-model="f.attempts" label="Attempts" type="number" class="w-24" />
            <div class="w-40"><FormControl v-model="f.ifNotPassed" label="If not passed" type="select" :options="NOT_PASSED_MODES" /></div>
          </template>
        </div>

        <!-- buttons & reminder: a summary, details on demand -->
        <p v-if="src === 'rm'" class="text-sm text-ink-gray-6">The RM gets a task to hold this session. The step is done when the RM marks the task Completed.</p>
        <div v-else class="rounded-6 border border-outline-gray-2 p-3 text-sm">
          <div class="flex items-start justify-between gap-3">
            <div class="space-y-0.5 text-ink-gray-7">
              <div>Buttons: <span class="text-ink-gray-9">{{ buttonsLine }}</span></div>
              <div>{{ reminderLine }}<template v-if="f.kind === '1-Many Session'"> · call task after {{ f.noShowLimit }} no-shows</template></div>
            </div>
            <button type="button" class="shrink-0 text-ink-blue-7 hover:underline" data-testid="step-more-toggle" @click="showMore = !showMore">{{ showMore ? 'Done' : 'Change' }}</button>
          </div>
          <div v-if="showMore" class="mt-3 space-y-3 border-t border-outline-gray-2 pt-3">
            <div class="flex flex-wrap items-center gap-2">
              <span v-if="info.done" class="rounded-4 bg-surface-gray-2 px-2 py-1 text-ink-gray-8" title="Finishes the step; always on"><span class="lucide-lock mr-1 inline-block size-3 align-[-1px]" />{{ info.done }}</span>
              <label class="flex items-center gap-1.5 rounded-4 border px-2 py-1"><input v-model="f.buttons.more" type="checkbox" data-testid="step-btn-more" />{{ REPLY_MORE }}</label>
              <label class="flex items-center gap-1.5 rounded-4 border px-2 py-1"><input v-model="f.buttons.help" type="checkbox" data-testid="step-btn-help" />{{ REPLY_HELP }}</label>
              <span v-if="f.buttons.more" class="flex items-center gap-1.5 text-ink-gray-7">· remind again after <FormControl v-model="f.moreTimeDays" type="number" class="w-16" data-testid="step-more-days" /> days</span>
            </div>
            <label class="flex items-center gap-1.5"><input v-model="f.reminder.on" type="checkbox" data-testid="step-rem-on" />Send reminders</label>
            <div v-if="f.reminder.on" class="grid grid-cols-3 gap-3">
              <FormControl v-model="f.reminder.days" label="First reminder after (days)" type="number" data-testid="step-rem-days" />
              <FormControl v-model="f.reminder.repeatDays" label="Repeat every (days)" type="number" data-testid="step-rem-repeat" />
              <FormControl v-model="f.reminder.max" label="Number of reminders" type="number" data-testid="step-rem-max" />
            </div>
            <div v-if="f.reminder.on">
              <FormControl v-model="f.reminder.text" label="Own reminder words (optional)" type="textarea" :rows="2" :placeholder="info.remind.replaceAll('{step}', f.title || 'the step')" data-testid="step-rem-text" />
              <p v-if="remLeft < 20" class="mt-1 text-xs" :class="remLeft < 0 ? 'text-ink-red-6' : 'text-ink-gray-5'">{{ remLeft }} characters left</p>
            </div>
            <div v-if="f.kind === '1-Many Session'" class="flex items-center gap-2 text-ink-gray-7">Call task after <FormControl v-model="f.noShowLimit" type="number" class="w-16" /> no-shows</div>
          </div>
        </div>
      </div>

      <!-- the live preview: one message at a time -->
      <aside class="rounded-6 bg-surface-gray-1 p-3 lg:sticky lg:top-0 lg:self-start" data-testid="step-preview">
        <div class="mb-2 text-sm font-medium text-ink-gray-8">Preview</div>
        <div class="mb-2 flex flex-wrap gap-1">
          <button v-for="m in story.filter((x) => !x.none)" :key="m.key" type="button" class="rounded-full px-2 py-0.5 text-xs" :class="shown?.key === m.key ? '!bg-[#171717] !text-white' : 'bg-surface-base text-ink-gray-7 hover:bg-surface-gray-2'" :data-tab="m.key" @click="shownKey = m.key">{{ TAB[m.key] || m.label }}</button>
        </div>
        <WaBubble v-if="shown && !shown.none" :msg="shown" bare :data-msg="shown.key" />
      </aside>
    </div>
    <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="open = false" /><Button variant="solid" :label="step ? 'Save step' : 'Add step'" data-testid="step-save" @click="save" /></div></template>
  </Dialog>
</template>
