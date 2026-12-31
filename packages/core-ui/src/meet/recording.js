// Every meeting must have a recording (product owner, 28 Dec 2026). No opt-out: 1-Many meets, 1-1 video meetings,
// internal Google Meet meetings and in-person meetings. Pure rules shared by both websites (code only, no data).
// State of a meeting: null (nothing required yet: cancelled, not over, not a meeting) · 'ok' (recording there) ·
// 'noshow' (nobody joined: nothing to record) · 'waiting' (over, still within missingRecordingHours) · 'missing'.
import { meetingKind, isOneToOne } from './rules.js'
import { clientJoinedOf } from './attendance.js'

const H = 3600000
export const RECORDING_KINDS = ['one_now', 'one_later', 'legacy', 'in_person', 'internal']
export const RECORDING_MISSING = 'Recording missing'
export const RECORDING_NO_SHOW = 'No-show: nothing recorded'
export const RECORDING_BLOCK_TEXT = 'Upload the recording first. Every meeting must have one.'
/** Over, without its recording (whether or not the waiting time has passed): it cannot be closed. */
export const needsRecording = (state) => state === 'waiting' || state === 'missing'

/** A video meeting nobody joined: a 1-1 whose client never came, an internal meeting with no one in it. */
export function nobodyJoined(e) {
  // the client didn't come (Google Meet, or the RM's No): nothing to record
  if (['one_now', 'one_later', 'legacy', 'in_person'].includes(meetingKind(e)) && clientJoinedOf(e) === false) return true
  const att = e?.meeting?.attendance
  if (!att) return false
  if (isOneToOne(e.meeting.kind)) return att.client?.joined === false
  if (e.meeting.kind === 'internal') return !Object.values(att.internal || {}).some(Boolean)
  return false
}
/** One 1-1 / internal / in-person event. `has`: it has a recording that is not hidden. */
export function eventRecording(e, { has = false, hours = 24, now = Date.now() } = {}) {
  if (!e || e.cancelled || !RECORDING_KINDS.includes(meetingKind(e))) return null
  if (has) return 'ok'
  if (!(e.end <= now || e.meeting?.attendance)) return null
  if (nobodyJoined(e)) return 'noshow'
  return e.end + hours * H <= now ? 'missing' : 'waiting'
}
export const meetEnd = (m) => m.actualEnd || m.start + m.duration * 60000
/** A 1-Many occurrence with zero attendees: Zoom counted nobody, or every registration here is marked absent. */
export function meetHadNobody(meet, invites = []) {
  if (meet?.totalParticipants === 0) return true
  if (!invites.length || Number(meet?.totalParticipants) > 2) return false // more than the host and co-host joined
  return invites.every((i) => i.attendance && !(i.attendance.attended === true || i.attendance.answer === 'yes'))
}
/** One 1-Many occurrence (the company meet). */
export function meetRecording(meet, { has = false, invites = [], hours = 24, now = Date.now() } = {}) {
  if (!meet || meet.status !== 'ended') return null
  if (has) return 'ok'
  if (meetHadNobody(meet, invites)) return 'noshow'
  return meetEnd(meet) + hours * H <= now ? 'missing' : 'waiting'
}
