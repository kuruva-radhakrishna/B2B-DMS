<script setup>
// Learning tracks (B2B_08 §4-§5): the list, and one track's page with its steps, publishing checks, versions, pause / archive,
// results (enrolees by status, step funnel, test results, escalations) and Enrol people.
import { ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, Dialog, FormControl, toast } from 'frappe-ui'
import { fmtDate } from '../format.js'
import { loadLibrary, loadQuizzes } from '../content/hub.js'
import { CATEGORIES, LND_PRODUCTS, LND_LANGUAGES, WHO_MAY_ENROL, TRACK_TONE, ENROLMENT_STATUSES, ENROL_TONE, KIND_INFO, OWN_TESTS, trackDays } from './rules.js'
import LndPill from './LndPill.vue'
import EnrolDialog from './EnrolDialog.vue'
import StepEditor from './StepEditor.vue'
import WaBubble from './WaBubble.vue'
const props = defineProps({ lnd: Object })
const L = props.lnd
const route = useRoute(); const router = useRouter()
// a step's content: a document or link from the Document Repository, or a quiz (28 Dec 2026)
onMounted(() => { loadLibrary(); loadQuizzes() })
const showArchived = ref(false); const q = ref('')
const rows = computed(() => L.db().lndTracks.filter((t) => (showArchived.value || t.status !== 'Archived') && t.title.toLowerCase().includes(q.value.toLowerCase())))
const count = (t, st) => L.db().lndEnrolments.filter((e) => e.trackId === t.id && (st ? st.includes(e.status) : true)).length
const selectedId = computed({ get: () => route.query.track || null, set: (v) => router.replace({ query: { ...route.query, track: v || undefined } }) })
const t = computed(() => (selectedId.value ? L.trackById(selectedId.value) : null))
const steps = computed(() => (t.value ? (L.editable(t.value) ? t.value.steps : L.stepsOf(t.value, t.value.version)) : []))
const userName = (id) => L.db().userById(id)?.name || '-'
const ownerOptions = computed(() => L.db().users.filter((u) => u.active && ['LND', 'LNDL', 'Admin'].includes(u.role)).map((u) => ({ label: u.name, value: u.id })))
const report = computed(() => (t.value ? L.trackReport(t.value) : null))
const check = computed(() => (t.value && L.editable(t.value) ? L.publishCheck(t.value) : { block: [], warn: [] }))
const warnings = computed(() => (t.value ? L.trackWarnings(t.value) : []))
const itemTitle = (s) => { const k = KIND_INFO[s.kind]?.source; if (k === 'rm') return 'with the RM'; if (k === 'meet') return s.meetId ? L.meetInfo(s.meetId)?.title || s.meetId : '(no meet chosen)'; if (k === 'url') return s.url || '(no web address)'; return L.itemById(s.itemId)?.title || '(nothing chosen)' }
const run = (fn, ok) => { try { const r = fn(); if (ok) toast.success(ok); return r } catch (e) { toast.error(e.message) } }

// ---- track details
const tf = ref({ open: false, id: null, title: '', category: '', products: [], language: 'English', description: '', owner: '', whoMayEnrol: 'lnd-owners', completionMarker: '', completionMessage: '' })
const toggle = (arr, v) => { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v) }
function newTrack() { tf.value = { open: true, id: null, title: '', category: '', products: [], language: 'English', description: '', owner: L.db().sessionUserId, whoMayEnrol: 'lnd-owners', completionMarker: '', completionMessage: '' } }
function editTrack() { const x = t.value; tf.value = { open: true, id: x.id, title: x.title, category: x.category, products: [...x.products], language: x.language, description: x.description, owner: x.owner, whoMayEnrol: x.whoMayEnrol, completionMarker: x.completionMarker, completionMessage: x.completionMessage || '' } }
function saveTrack() {
  const isNew = !tf.value.id
  const r = run(() => L.saveTrack(tf.value, tf.value.id), isNew ? 'Track created as a Draft. Now add its first step.' : 'Track saved')
  if (r) { tf.value.open = false; selectedId.value = r.id; if (isNew) setTimeout(() => { if (t.value?.id === r.id) addStep() }, 300) } // a new track goes straight on to its first step
}

// ---- steps
// product owner 29 Dec 2026: a step is built in the step editor (everything it sends, with a live preview); the track page
// shows each step as a card with its timing, buttons and reminder, and its messages on demand
const se = ref({ open: false, step: null, index: 0 })
function addStep() { se.value = { open: true, step: null, index: t.value.steps.length } }
function editStep(s, i) { se.value = { open: true, step: s, index: i } }
const shownMsgs = ref({}) // step id -> messages shown
const storyOf = (s, i) => L.sampleStory(t.value, s, i, steps.value.length, i > 0 ? steps.value[i - 1] : null)
/** The step in one line each: when it goes, its buttons, its reminder, its pass mark. */
function summary(s, i) {
  const c = L.cfgOf(s); const prevYes = i > 0 && KIND_INFO[steps.value[i - 1].kind]?.done === 'Yes, send next'
  const goes = i === 0 ? (Number(s.delayDays) ? `${s.delayDays} days after enrolment` : 'at enrolment') : `${Number(s.delayDays) ? `${s.delayDays} days after step ${i}` : `as soon as step ${i} is done`}${prevYes ? ' (at once on "Yes, send next")' : ''}`
  const rem = c.remOn ? `after ${c.remDays} days${c.max > 1 ? `, then every ${c.repeatDays} days, ${c.max} in all` : ''}; then the owner is asked to call` : 'none'
  const done = c.done ? `"${c.done}" finishes it` : OWN_TESTS.includes(s.kind) ? 'the test system reports the score' : c.info.source === 'rm' ? 'the RM completes the session task' : 'Zoom reports attendance'
  return { goes, buttons: c.quick.join(' · ') || 'none', rem, done, pass: s.passScore != null ? `pass ${s.passScore}%${s.ifNotPassed === 'Continue' ? ', continue if not passed' : ''}` : '' }
}

// ---- lifecycle
const moveCurrent = ref(false)
const pub = ref({ open: false })
function publish() { const r = run(() => L.publishTrack(t.value.id, { moveCurrent: moveCurrent.value }), 'Published'); if (r) { pub.value.open = false; if (r.moved) toast.success(`${r.moved} enrolee(s) moved to the new version`) } }
const pause = ref({ open: false, reason: '' })
function doPause() { if (run(() => L.pauseTrack(t.value.id, pause.value.reason), 'Track paused. Nothing is sent on it until it is resumed.') !== undefined) pause.value.open = false }
const enrolOpen = ref(false)
const days = computed(() => trackDays(steps.value))
</script>
<template>
  <div>
    <!-- list -->
    <template v-if="!t">
      <div class="flex flex-wrap items-center gap-2 border-b px-5 py-2.5">
        <FormControl v-model="q" class="w-72" placeholder="Search tracks" />
        <label class="flex items-center gap-1.5 text-sm text-ink-gray-7"><input v-model="showArchived" type="checkbox" class="rounded-4" /> Show archived</label>
        <div class="flex-1" />
        <Button v-if="L.canManage()" variant="solid" icon-left="lucide-plus" label="Create Track" data-testid="track-create" @click="newTrack" />
      </div>
      <table class="w-full table-fixed text-base" data-testid="tracks-table">
        <thead class="text-left text-sm text-ink-gray-5"><tr class="border-b"><th class="w-28 py-2 pl-5 font-normal">Track ID</th><th class="font-normal">Title</th><th class="w-32 font-normal">Category</th><th class="w-24 font-normal">Status</th><th class="w-20 font-normal">Version</th><th class="w-16 font-normal">Steps</th><th class="w-40 font-normal">Owner</th><th class="w-28 pr-5 text-right font-normal">Enrolled</th></tr></thead>
        <tbody>
          <tr v-for="x in rows" :key="x.id" class="cursor-pointer border-b hover:bg-surface-gray-1" data-testid="track-row" @click="selectedId = x.id">
            <td class="py-2 pl-5 text-sm tabular text-ink-gray-6">{{ x.id }}</td>
            <td class="truncate pr-3 text-ink-gray-9">{{ x.title }}</td>
            <td class="truncate text-sm text-ink-gray-7">{{ x.category }}</td>
            <td><LndPill :text="x.status" :tone="TRACK_TONE[x.status]" /></td>
            <td class="text-sm text-ink-gray-7">{{ x.version ? `v${x.version}` : 'Draft' }}</td>
            <td class="text-sm text-ink-gray-7">{{ x.steps.length }}</td>
            <td class="truncate text-sm text-ink-gray-7">{{ userName(x.owner) }}</td>
            <td class="pr-5 text-right text-sm text-ink-gray-7">{{ count(x, ['Active', 'Waiting for help', 'Paused']) }} active · {{ count(x) }} total</td>
          </tr>
        </tbody>
      </table>
      <p v-if="!rows.length" class="py-16 text-center text-base text-ink-gray-5">No tracks yet.</p>

    </template>

    <!-- one track -->
    <div v-else class="p-5" data-testid="track-page">
      <button class="mb-3 flex items-center gap-1 text-sm text-ink-gray-6 hover:text-ink-gray-9" @click="selectedId = null"><span class="lucide-arrow-left size-4" />All tracks</button>
      <div class="flex flex-wrap items-start gap-3">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2"><h2 class="text-xl font-medium text-ink-gray-9">{{ t.title }}</h2><LndPill :text="t.status" :tone="TRACK_TONE[t.status]" /><LndPill v-if="t.editing" text="New version draft" tone="amber" /></div>
          <p class="mt-1 text-sm text-ink-gray-6">{{ [t.category, t.language].filter(Boolean).join(' · ') }}<template v-if="t.description"> — {{ t.description }}</template></p>
        </div>
        <div class="flex flex-wrap gap-2">
          <Button v-if="L.canManage() && t.status !== 'Archived'" label="Edit details" icon-left="lucide-pencil" @click="editTrack" />
          <Button v-if="L.canEnrolOn(t)" variant="solid" label="Enrol people" icon-left="lucide-user-plus" data-testid="track-enrol" @click="enrolOpen = true" />
          <Button v-if="L.canPublishTracks() && L.editable(t)" variant="solid" theme="green" :label="t.version ? 'Publish new version' : 'Publish'" data-testid="track-publish" @click="pub.open = true" />
          <Button v-if="L.canPublishTracks() && !L.editable(t) && ['Published', 'Paused'].includes(t.status)" label="New version" @click="run(() => L.newVersion(t.id))" />
          <Button v-if="t.editing" label="Discard draft" @click="L.discardDraft(t.id)" />
          <Button v-if="t.status === 'Published' && L.canPauseTrack(t)" label="Pause track" data-testid="track-pause" @click="pause = { open: true, reason: '' }" />
          <Button v-if="t.status === 'Paused' && L.canPauseTrack(t)" label="Resume" @click="run(() => L.resumeTrack(t.id), 'Resumed')" />
          <Button v-if="L.canManage()" label="Copy" icon-left="lucide-copy" @click="run(() => { const c = L.copyTrack(t.id); selectedId = c.id }, 'Copied into a new Draft')" />
          <Button v-if="L.canPublishTracks() && t.status !== 'Archived'" label="Archive" icon-left="lucide-archive" @click="run(() => L.archiveTrack(t.id), 'Archived')" />
        </div>
      </div>
      <p v-if="t.status === 'Paused'" class="mt-3 rounded-4 bg-surface-amber-1 p-2 text-sm text-ink-amber-8">Paused: {{ t.pausedReason }}. No prompts or steps are sent to anyone on it.</p>
      <ul v-if="warnings.length" class="mt-3 rounded-4 bg-surface-amber-1 p-2 text-sm text-ink-amber-8"><li v-for="w in warnings" :key="w">{{ w }}</li></ul>
      <div v-if="check.block.length" class="mt-3 rounded-4 bg-surface-red-1 p-2 text-sm text-ink-red-7" data-testid="publish-blocks"><div class="font-medium">Before it can be published:</div><ul class="list-disc pl-5"><li v-for="b in check.block" :key="b">{{ b }}</li></ul></div>

      <div class="mt-5 flex items-center justify-between"><h3 class="text-lg font-medium text-ink-gray-8">Steps</h3>
        <span class="flex-1" /><router-link to="/documents" class="mr-3 text-sm text-ink-blue-7 hover:underline">Document Repository</router-link><router-link to="/quiz" class="mr-3 text-sm text-ink-blue-7 hover:underline">Quiz</router-link>
        <Button v-if="L.canManage() && L.editable(t)" label="Add step" icon-left="lucide-plus" data-testid="step-add" @click="addStep" /></div>
      <p v-if="!L.editable(t) && t.version" class="text-xs text-ink-gray-5">Steps of a published version are frozen because people are partway through them. Choose New version to change them.</p>
      <ol class="mt-2 space-y-2" data-testid="steps-table">
        <li v-for="(s, i) in steps" :key="s.id" class="rounded-6 border border-outline-gray-2" data-testid="step-row">
          <div class="flex items-start gap-3 p-3">
            <span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 text-sm font-medium text-ink-gray-7">{{ i + 1 }}</span>
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2"><span :class="KIND_INFO[s.kind]?.icon" class="size-4 text-ink-gray-6" /><span class="font-medium text-ink-gray-9">{{ s.title }}</span><LndPill :text="s.kind" tone="gray" /><span class="truncate text-sm text-ink-gray-6">{{ itemTitle(s) }}</span></div>

              <p class="mt-1 text-xs text-ink-gray-6">Goes {{ summary(s, i).goes }}<template v-if="summary(s, i).pass"> · {{ summary(s, i).pass }}</template></p>
            </div>
            <div class="flex shrink-0 items-center">
              <Button variant="ghost" size="sm" :label="shownMsgs[s.id] ? 'Hide messages' : 'Show messages'" :data-testid="`step-msgs-${i + 1}`" @click="shownMsgs[s.id] = !shownMsgs[s.id]" />
              <template v-if="L.editable(t) && L.canManage()"><Button variant="ghost" icon="lucide-arrow-up" :disabled="i === 0" @click="L.moveStep(t.id, s.id, -1)" /><Button variant="ghost" icon="lucide-arrow-down" :disabled="i === steps.length - 1" @click="L.moveStep(t.id, s.id, 1)" /><Button variant="ghost" icon="lucide-pencil" :data-testid="`step-edit-${i + 1}`" @click="editStep(s, i)" /><Button variant="ghost" icon="lucide-trash-2" @click="L.removeStep(t.id, s.id)" /></template>
            </div>
          </div>
          <div v-if="shownMsgs[s.id]" class="flex gap-3 overflow-x-auto border-t bg-surface-gray-1 p-3" data-testid="step-msgs">
            <div v-for="m in storyOf(s, i)" :key="m.key" class="w-72 shrink-0">
              <div class="mb-1 text-xs font-medium text-ink-blue-7">{{ m.label }}</div>
              <WaBubble v-if="!m.none" :msg="m" bare />
            </div>
          </div>
        </li>
      </ol>
      <div v-if="!steps.length" class="rounded-6 border border-dashed py-8 text-center text-sm text-ink-gray-5">No steps yet.<template v-if="L.canManage() && L.editable(t)"> <button class="text-ink-blue-7 hover:underline" @click="addStep">Add the first step</button>: a document, a link, a quiz, a test or a live session.</template></div>

      <template v-if="report && report.total">
        <h3 class="mb-2 mt-6 text-lg font-medium text-ink-gray-8">Results</h3>
        <div class="flex flex-wrap gap-2" data-testid="track-report"><span v-for="s in ENROLMENT_STATUSES" :key="s" class="rounded-4 border px-2 py-1 text-sm"><LndPill :text="s" :tone="ENROL_TONE[s]" /> <b class="ml-1">{{ report.byStatus[s] || 0 }}</b></span>
          <router-link :to="{ path: '/lnd/enrolments', query: { track: t.id } }" class="self-center text-sm text-ink-blue-7 hover:underline">Open the list</router-link></div>
        <table class="mt-3 w-full table-fixed text-sm">
          <thead class="text-left text-ink-gray-5"><tr class="border-b"><th class="w-8 py-1.5 font-normal">#</th><th class="font-normal">Step</th><th class="w-24 font-normal">Reached</th><th class="w-24 font-normal">Completed</th><th class="w-32 font-normal">Median days</th><th class="w-28 font-normal">Attempts</th><th class="w-24 font-normal">Pass rate</th><th class="w-24 font-normal">Avg score</th></tr></thead>
          <tbody><tr v-for="f in report.funnel" :key="f.n" class="border-b"><td class="py-1.5 text-ink-gray-6">{{ f.n }}</td><td class="truncate text-ink-gray-8">{{ f.title }}</td><td>{{ f.reached }}</td><td>{{ f.completed }}</td><td>{{ f.medianDays ?? '-' }}</td><td>{{ f.attempts || '-' }}</td><td>{{ f.passRate != null ? `${f.passRate}%` : '-' }}</td><td>{{ f.avgScore != null ? `${f.avgScore}%` : '-' }}</td></tr></tbody>
        </table>
        <p class="mt-2 text-sm text-ink-gray-6">Escalations: {{ report.escalations.open }} open · {{ report.escalations.completed }} completed · {{ report.escalations.rejected }} rejected</p>
      </template>
      <div class="mt-6 text-xs text-ink-gray-5"><div v-for="(h, i) in [...(t.history || [])].reverse().slice(0, 5)" :key="i">{{ fmtDate(h.at) }} · {{ userName(h.by) }} · {{ h.what }}</div></div>
    </div>

    <!-- dialogs -->
    <Dialog v-model:open="tf.open" :title="tf.id ? 'Edit track' : 'Create Track'" size="xl">
      <div class="space-y-3" data-testid="track-form">
        <FormControl v-model="tf.title" label="Title" required data-testid="track-title" />
        <FormControl v-model="tf.description" label="Description (shown to staff, and to the person in the first step's message)" type="textarea" :rows="2" />
        <div class="grid grid-cols-3 gap-3">
          <FormControl v-model="tf.category" label="Category" type="select" :options="[{ label: 'Choose…', value: '' }, ...CATEGORIES.map((c) => ({ label: c, value: c }))]" />
          <FormControl v-model="tf.language" label="Language" type="select" required :options="LND_LANGUAGES.map((c) => ({ label: c, value: c }))" />
          <FormControl v-model="tf.owner" label="Owner" type="select" :options="ownerOptions" />
        </div>
        <FormControl v-model="tf.whoMayEnrol" label="Who may enrol" type="select" :options="WHO_MAY_ENROL" />
        <div><div class="mb-1 text-sm text-ink-gray-6">Products (optional)</div><div class="flex flex-wrap gap-x-4 gap-y-1"><label v-for="p in LND_PRODUCTS" :key="p" class="flex items-center gap-1.5 text-sm"><input type="checkbox" class="rounded-4" :checked="tf.products.includes(p)" @change="toggle(tf.products, p)" />{{ p }}</label></div></div>
        <FormControl v-model="tf.completionMarker" label="Completion marker (shown on the record when completed)" placeholder="e.g. NISM V-A prep completed" />
        <FormControl v-model="tf.completionMessage" label="Message when the person completes the track (optional)" type="textarea" :rows="2" :placeholder="`Congratulations, Priya! You have completed ${tf.title || 'the track'}.${tf.completionMarker ? ' ' + tf.completionMarker + '.' : ''}`" />
        <p class="text-xs text-ink-gray-5">The track belongs to the {{ L.site }} server (this website) and never changes. It is saved as a Draft.</p>
      </div>
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="tf.open = false" /><Button variant="solid" label="Save" data-testid="track-save" @click="saveTrack" /></div></template>
    </Dialog>

    <StepEditor v-if="t" v-model:open="se.open" :lnd="lnd" :track="t" :step="se.step" :index="se.index" />
    <Dialog v-model:open="pub.open" title="Publish track" size="md">
      <div class="space-y-2 text-sm text-ink-gray-7">
        <p>Publishing freezes the steps as version {{ (t?.version || 0) + 1 }}. People already on the track stay on their version unless you move them.</p>
        <label v-if="t?.version" class="flex items-center gap-2"><input v-model="moveCurrent" type="checkbox" class="rounded-4" />Move current enrolees to the new version (they continue from the first step they have not completed)</label>
        <ul v-if="check.warn.length" class="list-disc pl-5 text-ink-amber-8"><li v-for="w in check.warn" :key="w">{{ w }}</li></ul>
      </div>
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="pub.open = false" /><Button variant="solid" theme="green" label="Publish" data-testid="publish-confirm" @click="publish" /></div></template>
    </Dialog>
    <Dialog v-model:open="pause.open" title="Pause track" size="md">
      <FormControl v-model="pause.reason" label="Reason" required type="textarea" :rows="2" />
      <template #actions><div class="flex justify-end gap-2"><Button label="Cancel" @click="pause.open = false" /><Button variant="solid" label="Pause" @click="doPause" /></div></template>
    </Dialog>
    <EnrolDialog v-if="t" v-model:open="enrolOpen" :lnd="lnd" :track-id="t.id" />
  </div>
</template>
