// Meetings: rules shared by both websites (code only, no data). Each website's src/services/meetings.js applies them to
// its own store. docs/MEETINGS_V3_REPORT.md

/** §3: the required choice when an event is a Video Conference. Labels and help are listed in docs/COPY_FOR_APPROVAL.md. */
// docs/MEETINGS_V3_REPORT.md: the bulk meet is no longer a Video Conference choice; interest is a tick on any client event.
export const VC_KINDS = [
  { value: 'one_now', label: '1-1 meeting now', help: 'Start a Google Meet now' },
  { value: 'one_later', label: '1-1 meeting later', help: 'Schedule a Google Meet for later' },
]
export const isOneToOne = (kind) => kind === 'one_now' || kind === 'one_later'
// product owner 28 Dec 2026: 1-1 Intro and Portal Training are event types of their own. They are online meetings and
// behave exactly like Video Conference, which stays the general type.
export const ONBOARDING_TYPES = ['1-1 Intro', 'Portal Training']
export const VIDEO_TYPES = ['Video Conference', ...ONBOARDING_TYPES]
export const isVideoType = (t) => VIDEO_TYPES.includes(t)
// product owner, 30 Dec 2026: a 1-1 Intro or Portal Training happens online (Google Meet: the recording, transcript, Gemini
// notes and chat come by themselves) or in person (at the BA's office or ours: the RM uploads the recording, notes optional).
// How it happens decides which files the meeting has.
export const IN_PERSON_KIND = { value: 'in_person', label: 'In person', help: "At the BA's office or ours. Upload the recording afterwards." }
export const vcKindsFor = (type) => (ONBOARDING_TYPES.includes(type) ? [...VC_KINDS, IN_PERSON_KIND] : VC_KINDS)
/** An onboarding meeting: by its type, or by the tag an older In-Person event still carries. */
export const isOnboardingEvent = (e) => ONBOARDING_TYPES.includes(e?.type) || ONBOARDING_TYPES.includes(e?.tag)
/** Older data: a Video Conference tagged 1-1 Intro / Portal Training takes that type (an In-Person Meeting keeps its type and tag). True when changed. */
export function normaliseEventType(e) {
  if (e?.type !== 'Video Conference' || !ONBOARDING_TYPES.includes(e.tag)) return false
  e.type = e.tag
  delete e.tag
  return true
}
/** An event's meeting kind: Video Conference events made before this change have none and read as "Video conference". */
export function meetingKind(e) {
  if (e?.meeting?.kind) return e.meeting.kind
  if (isVideoType(e?.type)) return 'legacy'
  if (e?.type === 'In-Person Meeting') return 'in_person'
  return null
}

/** The two meeting templates (§4.3). Their text is listed in docs/COPY_FOR_APPROVAL.md; real WhatsApp templates need Meta approval. */
export const MEETING_TEMPLATES = { bulk_meet_invite_personal: 'bulk', bulk_meet_invite_common: 'bulk', instant_meeting: 'one' }
export const isMeetingTemplate = (name) => !!MEETING_TEMPLATES[name]

/** Fills {client_name}, {meeting_link}, … ; an unknown variable is left as it is so a gap is visible, never invented. */
export const fillTemplate = (text, vars) => String(text || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null && vars[k] !== '' ? String(vars[k]) : m))

/** DECISION-MEET-V1-23 (default, confirm): what counts as a failed link message, and what as read. */
export const FAILED_STATUSES = new Set(['Failed', 'Invalid Number', 'Not on WhatsApp', 'Bounced'])
export const READ_STATUSES = new Set(['Read', 'Opened'])
/**
 * Link sent (§4.2) from the messages that carried this invitation's link, newest first:
 * { state: 'none' | 'sent' | 'failed', channel, status, at, count }.
 * A failed send followed by a good one counts as sent; the newest message decides.
 */
export function linkSentOf(messages) {
  const list = [...(messages || [])].sort((a, b) => b.at - a.at)
  if (!list.length) return { state: 'none', count: 0 }
  const m = list[0]
  return { state: FAILED_STATUSES.has(m.status) ? 'failed' : 'sent', channel: m.channel, status: READ_STATUSES.has(m.status) ? 'Read' : m.status, at: m.at, count: list.length }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const validEmail = (e) => EMAIL_RE.test(String(e || '').trim())

/** Indian-style date and time for messages: "Sat, 27 Dec 2026" and "5:00 pm" (IST). */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function meetDate(t) { const d = new Date(t); return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }
export function meetTime(t) { const d = new Date(t); let h = d.getHours(); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return `${h}:${String(d.getMinutes()).padStart(2, '0')} ${ap}` }
export const meetWhen = (t) => `${meetDate(t)}, ${meetTime(t)} IST`
