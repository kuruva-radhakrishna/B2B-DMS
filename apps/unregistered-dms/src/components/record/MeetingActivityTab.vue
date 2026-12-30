<script setup>
// Meeting Activity (both websites share the view and the rules: core-ui/record). Every record except Pool.
import { computed, onMounted, onUnmounted } from 'vue'
import MeetingActivity from '@mh/core-ui/record/MeetingActivity.vue'
import { meetingRows } from '@mh/core-ui/record/meetingActivity.js'
import { useDb } from '@/stores/db'
import { isAdmin } from '@/services/access'
import { liveData, pullLive, recordingNeed, meetRecordingNeed, meetById } from '@/services/meetings'

const props = defineProps({ client: Object, readonly: Boolean, since: Number })
const db = useDb()
const rows = computed(() => meetingRows({ client: props.client, events: db.events, invites: db.meetInvites, meets: db.meetCache,
  userName: (id) => db.userById(id)?.name || '', isAdmin: isAdmin(), readonly: props.readonly, since: props.since, liveData: liveData.value,
  recordingOf: ({ event, meetId }) => (event ? recordingNeed(event) : meetRecordingNeed(meetById(meetId))) }))
// "In meeting now": who is in a running meet is read from the meeting service while the tab is open
const readLive = () => {
  const mine = new Set(db.meetInvites.filter((i) => i.clientId === props.client.id && i.state === 'active').map((i) => i.meetId))
  for (const m of db.meetCache) if (m.status === 'live' && mine.has(m.meetId)) pullLive(m.meetId)
}
let timer = null
onMounted(() => { readLive(); timer = setInterval(readLive, 20000) })
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <MeetingActivity :rows="rows" />
</template>
