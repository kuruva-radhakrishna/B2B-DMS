// In-process stand-in for the website's meeting client (src/services/meetingClient.js), used ONLY by the seed generators.
// The real meetings.js rules (add to a bulk meet, register people, call outcomes, attendance) run unchanged; this module
// answers their calls the way services/meet-sim does (same shapes, same refusals), against an in-memory meeting database
// that the generator writes out as meet-sim's seed. One generator process = one website (globalThis.__SITE_KEY).
const MEET = (globalThis.__MEETDB ||= { version: 2, meets: [], registrations: [], unregistered: [], oneToOnes: [], tokens: {}, failNext: null, seq: 1000, settings: null, directory: {}, stats: {} })
export const meetDb = () => MEET
const CAP = 495 // Zoom Large Meeting 500, hosts included (B2B_07 §1.4)
const ok = (x = {}) => Promise.resolve({ ok: true, ...x })
const fail = (code, message) => Promise.resolve({ ok: false, code, message })
const site = () => globalThis.__SITE_KEY
const tok = (n) => { let s = ''; const A = 'abcdefghijkmnpqrstuvwxyz23456789'; for (let i = 0; i < n; i++) s += A[Math.floor(Math.random() * A.length)]; return s }
const nextId = (p) => `${p}-${++MEET.seq}`
const byId = (id) => MEET.meets.find((m) => m.meetId === id)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Generator helper (not part of the contract): put a meet straight into the database, as Admin created it earlier. */
export function seedMeet(m) { MEET.meets.push(m); return m }
/** What a website keeps in db.meetCache for a meet (meet-sim meetView without the Admin-only host link). */
export function meetView(m) {
  const regs = MEET.registrations.filter((r) => r.meetId === m.meetId && r.status === 'approved')
  const { hostStartLink, recordings, files, ...rest } = m // eslint-disable-line no-unused-vars
  const n = recordings?.length || 0
  return { ...rest, registrationCount: regs.length, registrationLimit: CAP, recordingCount: n, recordingStatus: m.status === 'ended' ? (n ? 'ready' : 'none') : null, attendanceStatus: m.status === 'ended' ? 'ready' : null }
}

export const registerForBulkMeet = ({ meetId, firstName, lastName, email, externalRef }) => {
  const m = byId(meetId); if (!m) return fail('MEET_NOT_FOUND', 'This bulk meet does not exist.')
  if (m.status !== 'scheduled' || Date.now() >= (m.registrationClosesAt || m.start)) return fail('REGISTRATION_CLOSED', 'Registration for this meet has closed.')
  const e = String(email || '').trim().toLowerCase()
  if (!String(firstName || '').trim()) return fail('BAD_REQUEST', 'First name is required.')
  if (!EMAIL_RE.test(e)) return fail('INVALID_EMAIL', 'The email address is not valid.')
  const active = MEET.registrations.filter((r) => r.meetId === meetId && r.status === 'approved')
  const same = active.find((r) => r.site === site() && r.externalRef === externalRef)
  if (same) return Promise.resolve({ ok: false, code: 'ALREADY_REGISTERED', message: 'This person is already registered for this meet.', registrationId: same.registrationId })
  if (active.some((r) => r.email === e)) return fail('EMAIL_ALREADY_REGISTERED', 'This email is already registered for this meet.')
  if (active.length >= CAP) return fail('REGISTRATION_CLOSED', 'This meet is full. Zoom allows 495 registrations (500 places, hosts included).')
  const r = { registrationId: nextId('RG'), meetId, site: site(), firstName: String(firstName).slice(0, 60), lastName: String(lastName || '').slice(0, 60), email: e, externalRef: String(externalRef).slice(0, 120),
    joinLink: `https://zoom.example/j/${m.meetingNumber}?r=${tok(22)}`, status: 'approved', createdAt: Date.now(), sessions: [] }
  MEET.registrations.push(r)
  return ok({ registrationId: r.registrationId, joinLink: r.joinLink })
}
export const cancelRegistration = ({ meetId, registrationId }) => {
  const r = MEET.registrations.find((x) => x.registrationId === registrationId && x.meetId === meetId && x.site === site())
  if (!r) return fail('MEET_NOT_FOUND', 'Registration not found.')
  r.status = 'cancelled'; r.cancelledAt = Date.now(); return ok({ status: 'cancelled' })
}
export const getBulkMeetAttendance = (meetId) => {
  const m = byId(meetId); if (!m) return fail('MEET_NOT_FOUND', 'This bulk meet does not exist.')
  if (m.status !== 'ended') return ok({ status: m.status, attendanceStatus: 'processing', actualStart: m.actualStart, actualEnd: m.actualEnd, registrants: [], unmatched: [] })
  const regs = MEET.registrations.filter((r) => r.meetId === meetId && r.site === site())
  return ok({ status: 'ended', attendanceStatus: 'ready', actualStart: m.actualStart, actualEnd: m.actualEnd, registrants: regs.map((r) => ({ registrationId: r.registrationId, status: r.status, sessions: r.sessions, email: r.email })), unmatched: [] })
}
export const getBulkMeetSummary = (meetId) => { const m = byId(meetId); return m ? ok({ status: m.status, actualStart: m.actualStart, actualEnd: m.actualEnd, totalParticipants: m.totalParticipants, peakParticipants: m.peakParticipants }) : fail('MEET_NOT_FOUND', 'This bulk meet does not exist.') }
export const getBulkMeetRecording = (meetId) => {
  const m = byId(meetId); const recs = m?.recordings || []
  return ok({ recordingStatus: recs.length ? 'ready' : 'none', recordings: recs.map((x) => ({ ...x, transcript: x.transcript ? { available: true, playbackId: `${x.id}-T` } : null })), files: (m?.files || []).map(({ text, ...f }) => f) }) // eslint-disable-line no-unused-vars
}
export const getBulkMeetLive = (meetId) => { const m = byId(meetId); return ok({ status: m?.status, actualStart: m?.actualStart, now: Date.now(), registrants: [] }) }
export const listBulkMeets = () => ok({ meets: MEET.meets.filter((m) => m.createdSite === site()).map(meetView) })
export const putBulkMeetStats = (meetId, stats) => { MEET.stats[`${meetId}:${site()}`] = stats; return ok() }
export const getBulkMeetStats = () => ok({ sites: {} })
export const getBulkSettings = () => ok({ settings: MEET.settings })
export const putDirectory = () => ok()
// not used by the generators: answer as an unreachable service so nothing silently half-works
const down = () => fail('PROVIDER_DOWN', 'The meeting service is not reachable right now. Try again in a moment.')
export const createBulkMeet = down, updateBulkMeet = down, cancelBulkMeet = down, putBulkSettings = down, getDirectory = down
export const createOneToOneMeeting = down, updateOneToOneMeeting = down, cancelOneToOneMeeting = down, getOneToOneAttendance = down, getOneToOneRecording = down
export const getFreeBusy = down, sendTestMessage = down, getClock = down, setClock = down, demoStartMeet = down, demoEndMeet = down
export const uploadMeetingRecording = down, getRecordingPlayback = down
