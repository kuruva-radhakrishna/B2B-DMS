<script setup>
// The meeting's recording, in its own pop-up (product owner, 10 Dec 2026): the event keeps the same form before and after
// the meeting; its Recording row has one button that opens this. Here: who joined, the player, and for an in-person
// meeting the upload. Google Meet meetings (1-1 and internal) get their recording by themselves; when it does not arrive it
// is uploaded here. Every meeting must have a recording (product owner, 28 Dec 2026); the other meeting files follow it.
// The media file loads only when Play is pressed, so lists and the event form never load recordings.
import { roleLabel } from '@/utils/labels'
import { computed } from 'vue'
import { Dialog, Button } from 'frappe-ui'
import { useDb } from '@/stores/db'
import MeetingFiles from '@/components/meetings/MeetingFiles.vue'
import UploadRecording from '@/components/meetings/UploadRecording.vue'
import MeetStatusPill from '@mh/core-ui/meet/MeetStatusPill.vue'
import { RECORDING_MISSING, RECORDING_NO_SHOW, RECORDING_BLOCK_TEXT } from '@mh/core-ui/meet/recording.js'
import { canUploadRecording, internalPresence, recordingNeed, recordingsOf, recordingNote, eventTypeLabel, recordingState, isVideoMeeting } from '@/services/meetings'
import { meetingKind } from '@mh/core-ui/meet/rules.js'
import { meetRange, meetDay, attendedText } from '@mh/core-ui/meet/time.js'

const props = defineProps({ event: { type: Object, required: true }, autoUpload: Boolean })
const open = defineModel('open', { default: false })
const db = useDb()
const kind = computed(() => meetingKind(props.event))
const att = computed(() => props.event.meeting?.attendance || null)
const presence = computed(() => internalPresence(props.event))
const everyone = computed(() => (att.value && kind.value === 'internal' ? props.event.attendees.map((id) => ({ id, name: db.userById(id)?.name || '', minutes: att.value.internal?.[id] || 0 })) : []))
const need = computed(() => recordingNeed(props.event))
const upload = computed(() => canUploadRecording(props.event))
const hasRecs = computed(() => recordingsOf({ eventId: props.event.id }).length > 0)
const when = computed(() => (props.event.allDay ? meetDay(props.event.start) : meetRange(props.event.start, Math.round((props.event.end - props.event.start) / 60000))))
const recState = computed(() => (isVideoMeeting(props.event) ? recordingState({ event: props.event }) : hasRecs.value ? 'ready' : null))
const clientJoined = computed(() => {
  const c = att.value?.client; if (!c || kind.value === 'internal') return ''
  if (c.joined === true) return attendedText({ minutes: c.minutes, rejoins: c.rejoins })
  if (c.joined === false) return c.match === 'name' ? `didn't join ('${c.displayName}' was not the client)` : "didn't join"
  return `joined as guest ('${c.displayName}') · ${c.minutes} min, not confirmed yet`
})
</script>
<template>
  <Dialog v-model:open="open" title="Recording &amp; files" size="2xl">
      <div class="space-y-4 text-base" data-meet-dialog data-testid="recording-dialog">
        <div>
          <div class="truncate text-ink-gray-9" :title="event.title">{{ event.title }} <span class="text-sm text-ink-gray-5">· {{ eventTypeLabel(event) }}</span></div>
          <div class="text-sm text-ink-gray-6">{{ when }}</div>
        </div>
        <div v-if="att" class="space-y-0.5 text-sm text-ink-gray-7" data-testid="recording-who">
          <p v-if="clientJoined">Client: {{ clientJoined }}</p>
          <p v-for="p in presence" :key="p.id">{{ p.name }} ({{ roleLabel(p.role) }}): {{ p.present ? `present, ${p.minutes} min` : 'not present' }}</p>
          <p v-if="everyone.length" data-testid="internal-attendance"><template v-for="(p, i) in everyone" :key="p.id">{{ i ? ' · ' : '' }}{{ p.name }}: {{ p.minutes ? `${p.minutes} min` : 'not present' }}</template></p>
        </div>
        <p v-if="need === 'missing'" class="flex flex-wrap items-center gap-2 text-sm text-ink-gray-7" data-testid="recording-missing"><MeetStatusPill :text="RECORDING_MISSING" tone="failed" />{{ RECORDING_BLOCK_TEXT }}</p>
        <p v-if="need === 'noshow'" class="text-sm text-ink-gray-6" data-testid="recording-noshow">{{ RECORDING_NO_SHOW }}</p>
        <p v-else-if="!hasRecs && !upload && recState !== 'processing' && recState !== 'none'" class="text-sm text-ink-gray-6">{{ recordingNote(event) || 'No recording yet.' }}</p>
        <MeetingFiles :event-id="event.id" :state="recState" :title="event.title" />
        <div v-if="upload" class="space-y-2">
          <UploadRecording :event="event" :auto-open="autoUpload" compact />
        </div>
      </div>
    <template #actions>
      <div class="flex justify-end"><Button label="Close" data-testid="recording-close" @click="open = false" /></div>
    </template>
  </Dialog>
</template>
