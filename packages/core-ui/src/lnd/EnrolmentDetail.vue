<script setup>
// One enrolment (B2B_08 §9.1): progress bar, each step's dates, score and attempts, the log, and the actions that fit the
// signed-in user (pause, resume, end, skip a step). "Demo: simulate" stands in for the person's WhatsApp reply, the quiz
// system's score and Zoom's attendance report (the same demo idea as the app's simulated WhatsApp replies).
import { ref, computed } from 'vue'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import { fmtDate, fmtDateTime } from '../format.js'
import { ENROL_TONE, STEP_TONE, END_REASONS, bestScore, OPEN_STATUSES } from './rules.js'
import WaBubble from './WaBubble.vue'
import LndPill from './LndPill.vue'
// demo mode = DEMO_MODE=true in .env (the same switch as the demo clock)
const props = defineProps({ lnd: Object, enrolment: Object, demo: { type: Boolean, default: typeof __DEMO_MODE__ !== 'undefined' && !!__DEMO_MODE__ } }) // eslint-disable-line no-undef
const L = props.lnd
const en = computed(() => props.enrolment)
const track = computed(() => L.trackById(en.value.trackId))
const p = computed(() => L.progressOf(en.value))
const cur = computed(() => L.currentIndex(en.value))
const defOf = (i) => L.stepDef(en.value, i)
const open = computed(() => OPEN_STATUSES.includes(en.value.status))
const can = computed(() => L.canManageEnrolment(en.value))
const curDef = computed(() => (cur.value >= 0 ? defOf(cur.value) : null))
const isTest = computed(() => ['Quiz', 'Mock Test'].includes(curDef.value?.kind)) // our own test: the test system reports the score
const isExt = computed(() => curDef.value?.kind === 'External Test') // another website: the person sends the score
const isMeet = computed(() => curDef.value?.kind === '1-Many Session')
const is11 = computed(() => curDef.value?.kind === '1-1 Session') // done when the RM completes the session task
const simButtons = computed(() => { const q = curDef.value ? L.quickOf(curDef.value) : []; return q.length ? q : ['Need help'] }) // the current step's own buttons
const userName = (id) => L.db().userById(id)?.name || (id ? id : 'System')
const run = (fn, ok) => { try { const r = fn(); if (ok) toast.success(ok); return r } catch (e) { toast.error(e.message) } }

const score = ref(80); const other = ref('')
const reply = (text) => run(() => L.receiveReply(en.value.id, text))
const end = ref({ open: false, reason: '', remark: '' })
const skip = ref({ open: false, reason: '' })
const doEnd = () => { if (run(() => L.endEnrolment(en.value.id, end.value.reason, end.value.remark), 'Enrolment ended') !== undefined) end.value.open = false }
const doSkip = () => { if (run(() => L.skipStep(en.value.id, skip.value.reason), 'Step skipped') !== undefined) skip.value.open = false }
const taskLink = computed(() => en.value.helpTaskId)
// product owner 28 Dec 2026: a step waiting for its delay shows as Scheduled with the time it goes
const nextAt = computed(() => (open.value ? L.nextStepAt(en.value) : null))
const askAt = computed(() => (open.value ? L.promptAt(en.value) : null)) // the open step's question, sent on its own later
const when = (t) => `${new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, ${new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}`
const stepStatus = (s, i) => (i === cur.value && nextAt.value && s.status === 'Not sent' ? 'Scheduled' : s.status)
// product owner 29 Dec 2026: a step opens to show its WhatsApp messages - what was sent, and what will be sent (the step
// and its reminder) exactly as the person will read them. The current step starts open.
const shown = ref(null)
const isShown = (i) => (shown.value === null ? i === cur.value : shown.value === i)
const toggle = (i) => { shown.value = isShown(i) ? -1 : i }
const preview = (i) => L.previewStep(en.value, i)
</script>
<template>
  <div class="space-y-4" :data-enrolment="en.id" data-testid="enrol-detail">
    <div class="flex flex-wrap items-center gap-3">
      <LndPill :text="en.status" :tone="ENROL_TONE[en.status]" data-testid="enrol-status" />
      <div class="h-2 w-48 overflow-hidden rounded-full bg-surface-gray-3"><div class="h-full bg-surface-green-5" :style="{ width: p.pct + '%' }" /></div>
      <span class="text-sm text-ink-gray-7">{{ p.done }} of {{ p.total }} steps · {{ p.pct }}%</span>
      <span class="text-sm text-ink-gray-5">enrolled {{ fmtDate(en.enrolledAt) }} by {{ userName(en.enrolledBy) }} · version {{ en.trackVersion }}</span>
    </div>
    <p v-if="en.status === 'Paused' && en.pausedReason" class="text-sm text-ink-amber-8">Paused: {{ en.pausedReason }}</p>
    <p v-if="en.endedReason && !open" class="text-sm text-ink-gray-6">{{ en.status === 'Completed' ? `Completed on ${fmtDate(en.completedAt)}${track?.completionMarker ? ': ' + track.completionMarker : ''}` : `${en.status}: ${en.endedReason}` }}</p>
    <p v-if="en.status === 'Waiting for help' && taskLink" class="text-sm text-ink-amber-8">An escalation task is open for the record's owner (<router-link :to="{ path: '/tasks', query: { open: taskLink } }" class="underline">open the task</router-link>).</p>

    <table class="w-full table-fixed text-sm">
      <thead class="text-left text-ink-gray-5"><tr class="border-b"><th class="w-8 py-1.5 font-normal">#</th><th class="font-normal">Step</th><th class="w-32 font-normal">Status</th><th class="w-28 font-normal">Sent</th><th class="w-28 font-normal">Completed</th><th class="w-40 font-normal">Score</th></tr></thead>
      <tbody>
        <template v-for="(s, i) in en.steps" :key="s.stepId">
        <tr class="cursor-pointer border-b hover:bg-surface-gray-1" :class="i === cur && open && 'bg-surface-blue-1'" :title="isShown(i) ? 'Hide the messages' : 'Show the messages of this step'" data-testid="enrol-step" @click="toggle(i)">
          <td class="py-1.5 text-ink-gray-6"><span :class="isShown(i) ? 'lucide-chevron-down' : 'lucide-chevron-right'" class="mr-0.5 inline-block size-3 align-middle text-ink-gray-5" />{{ i + 1 }}</td>
          <td class="truncate pr-2"><div class="truncate text-ink-gray-9">{{ defOf(i)?.title }}</div><div class="text-xs text-ink-gray-5">{{ defOf(i)?.kind }}<template v-if="s.replies.length"> · replies: {{ s.replies.map((r) => r.text).join(', ') }}</template></div></td>
          <td><LndPill :text="stepStatus(s, i)" :tone="STEP_TONE[stepStatus(s, i)]" /><div v-if="i === cur && askAt" class="mt-0.5 text-xs text-ink-blue-7" data-testid="enrol-step-ask">reminder {{ when(askAt) }} if no reply</div></td>
          <td class="text-ink-gray-7"><template v-if="s.sentAt">{{ fmtDate(s.sentAt) }}</template><span v-else-if="stepStatus(s, i) === 'Scheduled'" class="text-ink-blue-7" title="Goes after the step's delay days, within 9 AM to 8 PM" data-testid="enrol-step-due">{{ when(nextAt) }}</span><template v-else>-</template></td><td class="text-ink-gray-7">{{ s.completedAt ? fmtDate(s.completedAt) : '-' }}</td>
          <td class="text-ink-gray-7"><template v-if="s.attempts.length">best {{ bestScore(s) }}% · {{ s.attempts.length }} attempt{{ s.attempts.length === 1 ? '' : 's' }}</template><template v-else-if="s.noShows">{{ s.noShows }} no-show</template><template v-else>-</template></td>
        </tr>
        <!-- the step's messages: sent (as logged) and coming (as they will read) -->
        <tr v-if="isShown(i)" class="border-b bg-surface-gray-1" data-testid="enrol-step-preview">
          <td colspan="6" class="px-3 py-3">
            <div class="flex flex-wrap items-start gap-4">
              <div v-for="(m, k) in [...preview(i).sent.map((x) => ({ ...x, state: 'sent' })), ...preview(i).coming.map((x) => ({ ...x, state: 'coming' }))]" :key="k" class="w-80 max-w-full">
                <div class="mb-1 text-xs font-medium" :class="m.state === 'sent' ? 'text-ink-gray-6' : 'text-ink-blue-7'">
                  <template v-if="m.state === 'sent'">Sent {{ fmtDateTime(m.at) }} · {{ m.status }}</template>
                  <template v-else>{{ m.kind === 'step' ? 'Will send' : 'Reminder' }}{{ m.when ? ` on ${when(m.when)}` : '' }}<span v-if="m.note" class="font-normal text-ink-gray-5">{{ m.when ? ' · ' : ' · ' }}{{ m.note }}</span></template>
                </div>
                <WaBubble :msg="m" :sent="m.state === 'sent'" />
              </div>
              <p v-if="!preview(i).sent.length && !preview(i).coming.length" class="text-sm text-ink-gray-5">Nothing sent or waiting for this step.</p>
            </div>
          </td>
        </tr>
        </template>
      </tbody>
    </table>

    <div v-if="open && can" class="flex flex-wrap gap-2">
      <Button v-if="en.status !== 'Paused'" label="Pause" icon-left="lucide-pause" data-testid="enrol-pause" @click="run(() => L.pauseEnrolment(en.id, 'Paused by ' + userName(L.db().sessionUserId)), 'Paused')" />
      <Button v-else label="Resume" icon-left="lucide-play" data-testid="enrol-resume" @click="run(() => L.resumeEnrolment(en.id), 'Resumed')" />
      <Button label="End" icon-left="lucide-circle-stop" data-testid="enrol-end" @click="end = { open: true, reason: '', remark: '' }" />
      <Button v-if="(L.isLnd() || L.isAdmin()) && cur >= 0" label="Skip step" @click="skip = { open: true, reason: '' }" />
    </div>

    <div v-if="demo && L.canSimulate() && open && cur >= 0" class="rounded-4 border border-dashed p-3" data-testid="enrol-sim">
      <div class="mb-2 text-xs font-medium uppercase tracking-wide text-ink-gray-5">Demo: simulate what the person does</div>
      <div class="flex flex-wrap items-center gap-2">
        <Button v-for="b in simButtons" :key="b" size="sm" :label="b" :data-testid="`sim-${b}`" @click="reply(b)" />
        <FormControl v-model="other" class="w-44" placeholder="Other message…" /><Button size="sm" label="Send text" @click="reply(other || 'Hello')" />
        <Button size="sm" theme="red" label="STOP" @click="reply('STOP')" />
      </div>
      <div v-if="isTest" class="mt-2 flex items-center gap-2"><span class="text-sm text-ink-gray-6">Quiz system reports a score:</span><FormControl v-model="score" type="number" class="w-24" /><Button size="sm" label="Report score" data-testid="sim-score" @click="run(() => L.recordScore(en.id, score))" /></div>
      <div v-if="isExt" class="mt-2 flex items-center gap-2"><span class="text-sm text-ink-gray-6">The person replies with the score:</span><FormControl v-model="score" type="number" class="w-24" /><Button size="sm" label="Send score" data-testid="sim-ext-score" @click="reply(String(score))" /></div>
      <p v-if="is11" class="mt-2 text-xs text-ink-gray-6" data-testid="enrol-11-note">Step {{ cur + 1 }} is a 1-1 session with the RM. It completes when the RM marks the session task Completed (Tasks).</p>
      <div v-if="isMeet" class="mt-2 flex items-center gap-2"><span class="text-sm text-ink-gray-6">Zoom attendance report:</span><Button size="sm" label="Attended" @click="run(() => L.recordAttendance(en.id, true))" /><Button size="sm" label="No-show" @click="run(() => L.recordAttendance(en.id, false))" /></div>
      <div v-if="askAt" class="mt-2 text-xs text-ink-blue-7" data-testid="enrol-sim-ask"><template v-if="isTest">Step {{ cur + 1 }} is our own test: nothing is asked. If it is not taken, a reminder goes on {{ when(askAt) }}.</template><template v-else-if="isMeet">If the person has not attended, a reminder goes on {{ when(askAt) }}.</template><template v-else-if="isExt">"Done" asks for the score; if nothing is tapped, a reminder goes on {{ when(askAt) }}.</template><template v-else>If no button is tapped, a reminder goes on {{ when(askAt) }}. "Yes, send next" (or a typed "Done") sends the next step at once.</template></div>
      <div v-if="nextAt" class="mt-2 text-xs text-ink-blue-7" data-testid="enrol-sim-wait">Step {{ cur + 1 }} goes on {{ when(nextAt) }} (its delay, then 9 AM to 8 PM). A button tapped now is answered with the day it comes; move the demo clock on to send the step.</div>
      <div class="mt-2 text-xs text-ink-gray-5">Buttons are the current step's own. Steps wait for 9 AM to 8 PM IST; the demo clock moves time on.</div>
    </div>

    <details class="text-xs text-ink-gray-6"><summary class="cursor-pointer">Log ({{ (en.events || []).length }})</summary>
      <div v-for="(e, i) in [...(en.events || [])].reverse()" :key="i" class="border-b py-0.5">{{ fmtDateTime(e.at) }} · {{ e.what }}</div></details>

    <Dialog v-model:open="end.open" title="End enrolment" size="md">
      <div class="space-y-3"><FormControl v-model="end.reason" label="Reason" type="select" required :options="[{ label: 'Choose…', value: '' }, ...END_REASONS.map((r) => ({ label: r, value: r }))]" data-testid="end-reason" />
        <FormControl v-if="end.reason === 'Other'" v-model="end.remark" label="Remark" type="textarea" :rows="2" /></div>
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="end.open = false" /><Button variant="solid" theme="red" label="End enrolment" data-testid="end-confirm" @click="doEnd" /></div></template>
    </Dialog>
    <Dialog v-model:open="skip.open" title="Skip this step" size="md">
      <FormControl v-model="skip.reason" label="Reason" type="textarea" :rows="2" required />
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="skip.open = false" /><Button variant="solid" label="Skip" @click="doSkip" /></div></template>
    </Dialog>
  </div>
</template>
