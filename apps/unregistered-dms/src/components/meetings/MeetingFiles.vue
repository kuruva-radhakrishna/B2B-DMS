<script setup>
// "Recording & files" of one meeting or 1-Many occurrence (product owner, 28 Dec 2026): the video (or uploaded recording)
// first, then the transcript, chat and summary / notes to read here, then every other file, then what is missing and why.
// Access is the recording's own rule (canPlayRecording); only Admin downloads. Text is read only when a section is opened.
import { computed, ref } from 'vue'
import { Button, FormControl, toast } from 'frappe-ui'
import { useDb } from '@/stores/db'
import RecordingList from '@/components/meetings/RecordingList.vue'
import MediaPlayer from '@mh/core-ui/meet/MediaPlayer.vue'
import { parseTranscript, stamp } from '@mh/core-ui/meet/vtt.js'
import { fileLabel, PROVIDER, DROPPED_KINDS } from '@mh/core-ui/meet/files.js'
import { meetDate, meetTime } from '@mh/core-ui/meet/rules.js'
import { recordingsOf, meetingFilesOf, missingFiles, meetingFileText, canPlayRecording, canDownloadRecording, recordingPlayback, hideRecording, canAddMeetingFile, uploadMeetingFile } from '@/services/meetings'
import { isAdmin } from '@/services/access'
import DataSelect from '@mh/core-ui/components/DataSelect.vue'

const props = defineProps({ eventId: String, meetId: String, state: String, title: { type: String, default: 'Meeting' }, autoplay: Boolean })
const db = useDb()
const where = computed(() => ({ eventId: props.eventId || null, meetId: props.meetId || null }))
const recs = computed(() => recordingsOf(where.value))
const files = computed(() => meetingFilesOf(where.value).filter((f) => !DROPPED_KINDS.includes(f.kind))) // one video only (28 Dec 2026)
const missing = computed(() => missingFiles(where.value))
// product owner, 30 Dec 2026 ("too much information"): with no recording, the one line above the files says so - no list of
// every file not received, no Add file. Once the recording is here: one short line of what is still missing.
const hasMain = computed(() => recs.value.some((r) => !r.hidden))
const stillMissing = computed(() => (hasMain.value ? missing.value.filter((m) => !['video', 'recording'].includes(m.kind)).map((m) => m.text.split(':')[0]) : []))
const READ = ['transcript', 'chat', 'summary', 'notes']
const sections = computed(() => files.value.filter((f) => READ.includes(f.kind)).sort((a, b) => READ.indexOf(a.kind) - READ.indexOf(b.kind) || a.at - b.at))
const others = computed(() => files.value.filter((f) => !READ.includes(f.kind)).sort((a, b) => a.at - b.at))

const size = (b) => (!b ? '' : b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : b >= 1024 ** 2 ? `${(b / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
const meta = (f) => [PROVIDER[f.source], `${meetDate(f.at).replace(/^\w+, /, '')}, ${meetTime(f.at)}`, size(f.size), f.version > 1 ? `version ${f.version}` : '', f.uploadedBy ? `by ${db.userById(f.uploadedBy)?.name || ''}` : ''].filter(Boolean).join(' · ')
/** Text we can show here; an uploaded PDF or picture opens in a new tab instead. */
const isText = (f) => f.derived || f.text != null || /^text\//.test(f.mime || '')
const opensInTab = (f) => f.source === 'upload' && !isText(f) && /^(application\/pdf|image\/)/.test(f.mime || '')

const open = ref({}) // file id -> { loading, error, text }
async function toggle(f) {
  if (open.value[f.id]) { delete open.value[f.id]; return }
  open.value[f.id] = { loading: true }
  const r = await meetingFileText(f)
  open.value[f.id] = r.ok ? { text: r.text } : { error: r.message }
}
const q = ref('')
const linesOf = (f) => {
  const all = parseTranscript(open.value[f.id]?.text); const s = q.value.trim().toLowerCase()
  return s ? all.filter((l) => `${l.speaker} ${l.text}`.toLowerCase().includes(s)) : all
}
const player = ref(null)
const jump = (at) => player.value?.seekTo(at)
const canJump = computed(() => recs.value.some((r) => !r.hidden && canPlayRecording(r)))

async function download(f) {
  if (f.mediaType) { const r = await recordingPlayback(f, { download: true }); if (!r.ok) { toast.error(r.message); return } save(r.url, f.name); return }
  if (f.source === 'upload' && !isText(f)) { save(`/api/files/${f.fileId}?download=1`, f.name); return }
  const r = await meetingFileText(f, { download: true }); if (!r.ok) { toast.error(r.message); return }
  const url = URL.createObjectURL(new Blob([r.text], { type: f.mime || 'text/plain' }))
  save(url, f.name); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function save(url, name) { const a = document.createElement('a'); a.href = url; a.download = name || ''; document.body.appendChild(a); a.click(); a.remove() }
const playing = ref('')

const hiding = ref(''); const reason = ref('')
function hide(f) { const r = hideRecording(f, reason.value); if (!r.ok) { toast.error(r.message); return } hiding.value = ''; toast.success('File hidden') }

const canAdd = computed(() => canAddMeetingFile(where.value))
const addKind = ref('notes'); const input = ref(null); const adding = ref(false)
async function picked(e) {
  const file = e.target.files?.[0]; e.target.value = ''
  if (!file) return
  adding.value = true
  const r = await uploadMeetingFile(where.value, file, addKind.value)
  adding.value = false
  if (!r.ok) toast.error(r.message); else toast.success('File added')
}
</script>
<template>
  <div class="space-y-3" data-testid="meeting-files">
    <RecordingList v-if="meetId || recs.length || state === 'processing' || state === 'none'" ref="player" :event-id="eventId" :meet-id="meetId" :state="state" :title="title" :autoplay="autoplay" :no-transcript="sections.some((f) => f.kind === 'transcript')" />

    <section v-for="f in sections" :key="f.id" class="rounded-6 border border-outline-gray-2" :data-testid="`meeting-file-${f.kind}`">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <div class="min-w-0 flex-1"><div class="text-sm font-medium text-ink-gray-8">{{ fileLabel(f) }}</div><div class="truncate text-xs text-ink-gray-6" :title="f.name">{{ meta(f) }}</div></div>
        <span v-if="f.hidden" class="text-xs text-ink-gray-6">Hidden by Admin: {{ f.hidden.reason }}</span>
        <span v-else-if="!canPlayRecording(f)" class="flex items-center gap-1 text-xs text-ink-gray-6"><span class="lucide-lock size-3.5" aria-hidden="true" />You do not have access</span>
        <template v-else>
          <a v-if="opensInTab(f)" :href="`/api/files/${f.fileId}`" target="_blank" rel="noopener" class="text-sm text-ink-gray-7 underline">Preview</a>
          <Button v-else-if="isText(f)" size="sm" variant="ghost" :label="open[f.id] ? 'Close' : 'Read'" :data-testid="`meeting-file-read-${f.kind}`" @click="toggle(f)" />
          <Button v-if="canDownloadRecording()" size="sm" variant="ghost" icon="lucide-download" :aria-label="`Download ${f.name}`" @click="download(f)" />
          <button v-if="isAdmin() && !f.derived && hiding !== f.id" type="button" class="text-xs text-ink-gray-6 underline" @click="hiding = f.id; reason = ''">Hide</button>
        </template>
      </div>
      <div v-if="hiding === f.id" class="flex flex-wrap items-center gap-2 px-3 pb-2"><FormControl v-model="reason" placeholder="Why hide this file" class="w-64 max-w-full" aria-label="Why hide this file" /><Button size="sm" theme="red" variant="solid" label="Hide" :disabled="!reason.trim()" @click="hide(f)" /><Button size="sm" label="Keep" @click="hiding = ''" /></div>
      <div v-if="open[f.id]" class="border-t border-outline-gray-1 px-3 py-2">
        <p v-if="open[f.id].loading" class="text-sm text-ink-gray-6">Opening…</p>
        <p v-else-if="open[f.id].error" class="text-sm text-ink-red-7" role="alert">{{ open[f.id].error }}</p>
        <template v-else-if="f.kind === 'transcript'">
          <input v-model="q" type="search" placeholder="Search the transcript" aria-label="Search the transcript" class="mb-2 h-7 w-full rounded-4 border-0 bg-surface-gray-2 px-2 text-sm text-ink-gray-8" data-testid="transcript-inline-search" />
          <ol class="dms-scroll max-h-64 space-y-1.5 overflow-y-auto text-sm" data-testid="transcript-inline">
            <li v-for="(l, i) in linesOf(f)" :key="i" class="grid grid-cols-[3.5rem_1fr] gap-2">
              <button v-if="l.at != null && canJump" type="button" class="text-left tabular-nums text-ink-blue-7 hover:underline" :aria-label="`Play from ${stamp(l.at)}`" @click="jump(l.at)">{{ stamp(l.at) }}</button>
              <span v-else class="tabular-nums text-ink-gray-5">{{ stamp(l.at) }}</span>
              <span class="min-w-0 text-ink-gray-8"><b v-if="l.speaker" class="font-medium text-ink-gray-9">{{ l.speaker }}: </b>{{ l.text }}</span>
            </li>
            <li v-if="!linesOf(f).length" class="text-ink-gray-6">No line matches your search.</li>
          </ol>
        </template>
        <pre v-else class="dms-scroll max-h-64 overflow-y-auto whitespace-pre-wrap font-sans text-sm text-ink-gray-8">{{ open[f.id].text }}</pre>
      </div>
    </section>

    <div v-if="others.length" data-testid="meeting-files-other">
      <div class="mb-1 text-sm font-medium text-ink-gray-8">Other files</div>
      <ul class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-2">
        <li v-for="f in others" :key="f.id" class="px-3 py-2" :data-testid="`meeting-file-${f.kind}`">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div class="min-w-0 flex-1"><div class="truncate text-sm text-ink-gray-8" :title="f.name">{{ fileLabel(f) }}<template v-if="f.kind === 'document' || f.kind === 'notes'"> · {{ f.name }}</template></div><div class="truncate text-xs text-ink-gray-6">{{ meta(f) }}</div></div>
            <span v-if="f.hidden" class="text-xs text-ink-gray-6">Hidden by Admin: {{ f.hidden.reason }}</span>
            <span v-else-if="!canPlayRecording(f)" class="flex items-center gap-1 text-xs text-ink-gray-6"><span class="lucide-lock size-3.5" aria-hidden="true" />You do not have access</span>
            <template v-else>
              <Button v-if="f.mediaType" size="sm" variant="ghost" :label="playing === f.id ? 'Close' : 'Play'" @click="playing = playing === f.id ? '' : f.id" />
              <a v-else-if="opensInTab(f)" :href="`/api/files/${f.fileId}`" target="_blank" rel="noopener" class="text-sm text-ink-gray-7 underline">Preview</a>
              <Button v-else-if="isText(f)" size="sm" variant="ghost" :label="open[f.id] ? 'Close' : 'Preview'" @click="toggle(f)" />
              <Button v-if="canDownloadRecording()" size="sm" variant="ghost" icon="lucide-download" :aria-label="`Download ${f.name}`" @click="download(f)" />
              <button v-if="isAdmin() && !f.derived && hiding !== f.id" type="button" class="text-xs text-ink-gray-6 underline" @click="hiding = f.id; reason = ''">Hide</button>
            </template>
          </div>
          <div v-if="hiding === f.id" class="mt-1 flex flex-wrap items-center gap-2"><FormControl v-model="reason" placeholder="Why hide this file" class="w-64 max-w-full" aria-label="Why hide this file" /><Button size="sm" theme="red" variant="solid" label="Hide" :disabled="!reason.trim()" @click="hide(f)" /><Button size="sm" label="Keep" @click="hiding = ''" /></div>
          <MediaPlayer v-if="playing === f.id" class="mt-2" :media-type="f.mediaType" :duration="f.duration" :label="f.name" :can-download="canDownloadRecording()" :load="(o) => recordingPlayback(f, o)" />
          <pre v-if="open[f.id]" class="dms-scroll mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-sans text-sm text-ink-gray-8">{{ open[f.id].loading ? 'Opening…' : open[f.id].error || open[f.id].text }}</pre>
        </li>
      </ul>
    </div>

    <p v-if="stillMissing.length" class="text-sm text-ink-gray-6" data-testid="meeting-files-missing">Not received: {{ stillMissing.join(', ') }}</p>

    <div v-if="canAdd && hasMain" class="flex flex-wrap items-center gap-2" data-testid="meeting-files-add">
      <div class="w-44"><DataSelect v-model="addKind" compact :clearable="false" :options="[{ value: 'notes', label: 'Notes or minutes' }, { value: 'document', label: 'Other file' }]" aria-label="Kind of file" /></div>
      <Button size="sm" icon-left="lucide-paperclip" label="Add file" :loading="adding" @click="input.click()" />
      <span class="text-xs text-ink-gray-6">Optional, up to 10 MB.</span>
      <input ref="input" type="file" class="hidden" data-testid="meeting-file-input" @change="picked" />
    </div>
  </div>
</template>
