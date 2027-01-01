<script setup>
// product owner 28 Dec 2026: recurring 1-Many meets - the "Recurring meeting" tick and its fields, under Date and start in
// both websites' meet editor (modelled on Zoom). Works on the editor's draft; the rules are in meet/recurrence.js.
import { computed, watch } from 'vue'
import { FormControl, Checkbox } from 'frappe-ui'
import { FREQUENCIES, REPEAT_MAX, REPEAT_UNIT, WEEKDAYS, NTHS, REGISTRATION_MODES, MAX_SESSIONS, defaultRecurrence, recurrenceSummary, recurrenceProblems, sessionDates, isoDate } from './recurrence.js'
import { nonWorkingReason, wdDayMonth } from './bulk.js'

const props = defineProps({
  draft: { type: Object, required: true }, // { recurring, recurrence, registration, seriesId }
  start: { type: Number, default: NaN }, // the chosen date and time
  calendar: { type: Object, default: null }, // company working days and holidays, for the warning
})
const d = computed(() => props.draft)
const rec = computed(() => d.value.recurrence)
const existing = computed(() => !!d.value.seriesId) // a series already: it stays one, and keeps its way of registering
const repeatOptions = computed(() => Array.from({ length: REPEAT_MAX[rec.value.freq] }, (_, i) => ({ label: String(i + 1), value: i + 1 })))
const unit = computed(() => `${REPEAT_UNIT[rec.value.freq]}${Number(rec.value.interval) === 1 ? '' : 's'}`)
const problems = computed(() => (d.value.recurring && Number.isFinite(props.start) ? recurrenceProblems(props.start, rec.value) : []))
const dates = computed(() => (d.value.recurring ? sessionDates(props.start, rec.value) : []))
const summary = computed(() => (d.value.recurring && !problems.value.length && dates.value.length ? recurrenceSummary(props.start, rec.value) : ''))
const otherFirst = computed(() => !existing.value && dates.value.length && isoDate(dates.value[0]) !== isoDate(props.start))
const offDays = computed(() => (summary.value && props.calendar ? dates.value.filter((t) => nonWorkingReason(t, props.calendar)).length : 0))
function toggle(on) {
  d.value.recurring = !!on
  if (on && !d.value.recurrence) d.value.recurrence = defaultRecurrence(props.start)
}
function tickDay(day, on) { rec.value.weekdays = on ? [...new Set([...rec.value.weekdays, day])] : rec.value.weekdays.filter((x) => x !== day) }
function setFreq(f) { rec.value.freq = f; if (rec.value.interval > REPEAT_MAX[f]) rec.value.interval = 1 }
// the weekday and day of the month follow the chosen date until Admin picks others
watch(() => props.start, (now, was) => {
  if (existing.value || !rec.value || !Number.isFinite(now) || !Number.isFinite(was)) return
  const a = new Date(was); const b = new Date(now)
  if (rec.value.weekdays.length === 1 && rec.value.weekdays[0] === a.getDay()) rec.value.weekdays = [b.getDay()]
  if (rec.value.monthly.day === a.getDate()) Object.assign(rec.value.monthly, { day: b.getDate(), nth: Math.min(4, Math.ceil(b.getDate() / 7)), weekday: b.getDay() })
})
</script>
<template>
  <div class="space-y-2" data-testid="bm-recurrence">
    <label class="flex items-center gap-2 pt-1 text-ink-gray-8"><Checkbox :model-value="d.recurring" :disabled="existing" data-testid="bm-recurring" @update:model-value="toggle" />Recurring meeting</label>
    <div v-if="d.recurring && rec" class="space-y-3 rounded-8 border border-outline-gray-2 p-3">
      <div class="flex flex-wrap items-center gap-2">
        <span class="w-28 shrink-0 text-ink-gray-6">Recurrence</span>
        <div class="w-32"><FormControl :model-value="rec.freq" type="select" :options="FREQUENCIES" aria-label="Recurrence" data-testid="bm-freq" @update:model-value="setFreq" /></div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="w-28 shrink-0 text-ink-gray-6">Repeat every</span>
        <div class="w-20"><FormControl v-model="rec.interval" type="select" :options="repeatOptions" aria-label="Repeat every" data-testid="bm-interval" /></div>
        <span class="text-ink-gray-7">{{ unit }}</span>
      </div>
      <div v-if="rec.freq === 'weekly'" class="flex flex-wrap items-start gap-2">
        <span class="w-28 shrink-0 text-ink-gray-6">Occurs on</span>
        <div class="flex flex-wrap gap-x-3 gap-y-1">
          <label v-for="w in WEEKDAYS" :key="w.value" class="flex items-center gap-1.5 text-ink-gray-8"><Checkbox :model-value="rec.weekdays.includes(w.value)" :data-testid="`bm-wd-${w.value}`" @update:model-value="(v) => tickDay(w.value, v)" />{{ w.label }}</label>
        </div>
      </div>
      <div v-else-if="rec.freq === 'monthly'" class="flex flex-wrap items-start gap-2">
        <span class="w-28 shrink-0 pt-1.5 text-ink-gray-6">Occurs on</span>
        <div class="space-y-2">
          <div class="flex flex-wrap items-center gap-2">
            <label class="flex items-center gap-1.5 text-ink-gray-8"><input v-model="rec.monthly.mode" type="radio" value="day" data-testid="bm-monthly-day" />Day</label>
            <div class="w-20"><FormControl v-model="rec.monthly.day" type="number" min="1" max="31" :disabled="rec.monthly.mode !== 'day'" aria-label="Day of the month" /></div>
            <span class="text-ink-gray-7">of the month</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label class="flex items-center gap-1.5 text-ink-gray-8"><input v-model="rec.monthly.mode" type="radio" value="nth" data-testid="bm-monthly-nth" />The</label>
            <div class="w-28"><FormControl v-model="rec.monthly.nth" type="select" :options="NTHS" :disabled="rec.monthly.mode !== 'nth'" aria-label="Which week" /></div>
            <div class="w-24"><FormControl v-model="rec.monthly.weekday" type="select" :options="WEEKDAYS" :disabled="rec.monthly.mode !== 'nth'" aria-label="Day of the week" /></div>
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Ends">
        <span class="w-28 shrink-0 text-ink-gray-6">Ends</span>
        <label class="flex items-center gap-1.5 text-ink-gray-8"><input v-model="rec.end.mode" type="radio" value="by" data-testid="bm-end-by" />On</label>
        <div class="w-36"><FormControl v-model="rec.end.date" type="date" format="D MMM YYYY" :disabled="rec.end.mode !== 'by'" aria-label="Last session date" data-testid="bm-end-date" /></div>
        <label class="ml-2 flex items-center gap-1.5 text-ink-gray-8"><input v-model="rec.end.mode" type="radio" value="after" data-testid="bm-end-after" />After</label>
        <div class="w-20"><FormControl v-model="rec.end.count" type="number" min="2" :max="MAX_SESSIONS" :disabled="rec.end.mode !== 'after'" aria-label="Number of sessions" data-testid="bm-end-count" /></div>
        <span class="text-ink-gray-7">sessions</span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <span class="w-28 shrink-0 text-ink-gray-6">Registration</span>
        <div class="w-56"><FormControl v-model="d.registration" type="select" :options="REGISTRATION_MODES" :disabled="existing" aria-label="Registration" data-testid="bm-registration" /></div>
        <span class="text-sm text-ink-gray-6">{{ d.registration === 'all' ? 'One registration covers every date.' : 'A person is invited to one chosen date.' }}</span>
      </div>
      <p v-if="problems.length" class="text-sm text-ink-red-7" role="alert" data-testid="bm-recurrence-problem">{{ problems[0] }}</p>
      <p v-else-if="summary" class="text-sm font-medium text-ink-gray-8" data-testid="bm-recurrence-summary">{{ summary }}</p>
      <p v-if="otherFirst && summary" class="text-sm text-ink-gray-6">The first session is {{ wdDayMonth(dates[0]) }}, the first date that matches.</p>
      <p v-if="offDays" class="text-sm text-ink-amber-8">{{ offDays }} of these dates {{ offDays === 1 ? 'is' : 'are' }} not a working day. You can still choose them.</p>
      <p class="text-xs text-ink-gray-5">Every session has the same time and duration, and its own joining link, registrations, messages and recording.</p>
    </div>
  </div>
</template>
