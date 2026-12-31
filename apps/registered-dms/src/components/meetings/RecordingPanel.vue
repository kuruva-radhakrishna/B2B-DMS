<script setup>
// The meeting's "Recording & files", inside the event window (product owner, 30 Dec 2026: "can't we have recording and all in a
// single pop-up, by expanding the window?"). Play recording / Details in the event widen the event window and show this beside
// the form; no second pop-up. Here: who joined, the player, the other files, and the upload when one is needed.
// What a meeting has depends on how it happened: online on Google Meet (Google Workspace Business Standard: the recording,
// transcript, Gemini notes and chat log come by themselves; there is no attendance report on this plan) or in person (the
// recording is uploaded, notes optional). The media file loads only when it plays.
import { roleLabel } from '@/utils/labels'
import { computed } from 'vue'
import { Button } from 'frappe-ui'
import { useDb } from '@/stores/db'
import MeetingFiles from '@/components/meetings/MeetingFiles.vue'
import UploadRecording from '@/components/meetings/UploadRecording.vue'
import MeetStatusPill from '@mh/core-ui/meet/MeetStatusPill.vue'
import { RECORDING_MISSING, RECORDING_NO_SHOW, RECORDING_BLOCK_TEXT } from '@mh/core-ui/meet/recording.js'
import { canUploadRecording, internalPresence, recordingNeed, recordingsOf, recordingNote, recordingState, isVideoMeeting } from '@/services/meetings'
import { meetingKind } from '@mh/core-ui/meet/rules.js'
import { attendedText } from '@mh/core-ui/meet/time.js'

const props = defineProps({ event: { type: Object, required: true }, autoplay: Boolean })
defineEmits(['close'])
const db = useDb()
const kind = computed(() => meetingKind(props.event))
const att = computed(() => props.event.meeting?.attendance || null)
const presence = computed(() => internalPresence(props.event))
const everyone = computed(() => (att.value && kind.value === 'internal' ? props.event.attendees.map((id) => ({ id, name: db.userById(id)?.name || '', minutes: att.value.internal?.[id] || 0 })) : []))
const need = computed(() => recordingNeed(props.event))
const upload = computed(() => canUploadRecording(props.event))
const hasRecs = computed(() => recordingsOf({ eventId: props.event.id }).length > 0)
const recState = computed(() => (isVideoMeeting(props.event) ? recordingState({ event: props.event }) : hasRecs.value ? 'ready' : null))
const how = computed(() => (kind.value === 'in_person' ? 'In person' : isVideoMeeting(props.event) ? 'Online · Google Meet' : ''))
const clientJoined = computed(() => {
  const c = att.value?.client; if (!c || kind.value === 'internal') return ''
  if (c.joined === true) return attendedText({ minutes: c.minutes, rejoins: c.rejoins })
  if (c.joined === false) return c.match === 'name' ? `didn't join ('${c.displayName}' was not the client)` : "didn't join"
  return `joined as guest ('${c.displayName}') · ${c.minutes} min, not confirmed yet`
})
</script>
<template>
  <section class="min-w-0 space-y-4 text-base" data-meet-dialog data-testid="recording-dialog">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-lg font-semibold text-ink-gray-9">Recording &amp; files<span v-if="how" class="ml-2 text-sm font-normal text-ink-gray-5" data-testid="recording-how">{{ how }}</span></h3>
      <Button variant="ghost" icon="lucide-panel-right-close" aria-label="Hide recording and files" title="Hide" data-testid="recording-close" @click="$emit('close')" />
    </div>
    <div v-if="att" class="space-y-0.5 text-sm text-ink-gray-7" data-testid="recording-who">
      <p v-if="clientJoined">Client: {{ clientJoined }}</p>
      <p v-for="p in presence" :key="p.id">{{ p.name }} ({{ roleLabel(p.role) }}): {{ p.present ? `present, ${p.minutes} min` : 'not present' }}</p>
      <p v-if="everyone.length" data-testid="internal-attendance"><template v-for="(p, i) in everyone" :key="p.id">{{ i ? ' · ' : '' }}{{ p.name }}: {{ p.minutes ? `${p.minutes} min` : 'not present' }}</template></p>
    </div>
    <p v-if="need === 'missing'" class="flex flex-wrap items-center gap-2 text-sm text-ink-gray-7" data-testid="recording-missing"><MeetStatusPill :text="RECORDING_MISSING" tone="failed" />{{ RECORDING_BLOCK_TEXT }}</p>
    <p v-if="need === 'noshow'" class="text-sm text-ink-gray-6" data-testid="recording-noshow">{{ RECORDING_NO_SHOW }}</p>
    <p v-else-if="!hasRecs && !upload && recState !== 'processing' && recState !== 'none'" class="text-sm text-ink-gray-6">{{ recordingNote(event) || 'No recording yet.' }}</p>
    <MeetingFiles :event-id="event.id" :state="recState" :title="event.title" :autoplay="autoplay" />
    <UploadRecording v-if="upload" :event="event" compact />
  </section>
</template>
