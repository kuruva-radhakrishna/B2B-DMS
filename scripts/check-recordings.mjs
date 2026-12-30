// In-memory check of the compulsory-recording rule (product owner, 28 Dec 2026) against the real meetings.js of one website:
//   node scripts/check-recordings.mjs [registered|unregistered]      (no argument: both)
// No servers and no seed files are touched.
import { register } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const site = process.argv[2]
if (!site) {
  const codes = ['unregistered', 'registered'].map((s) => spawnSync(process.execPath, [fileURLToPath(import.meta.url), s], { stdio: 'inherit' }).status)
  process.exit(codes.some(Boolean) ? 1 : 0)
}
const srcRoot = path.join(ROOT, `apps/${site}-dms/src`)
register('./seedgen/loader.mjs', { parentURL: import.meta.url, data: { srcRoot, dbShim: path.join(ROOT, 'scripts/seedgen/plain-db.mjs') } })
globalThis.__SITE_KEY = site === 'registered' ? 'investor' : 'prospect'
const { setState } = await import('./seedgen/plain-db.mjs')
const MT = await import(pathToFileURL(path.join(srcRoot, 'services/meetings.js')).href)

const H = 3600000; const DAY = 24 * H; const now = Date.now()
const person = (id, role, reportsTo = null) => ({ id, name: id, role, reportsTo, active: true, email: `${id}@mail.example` })
const event = (id, type, kind, end, extra = {}) => ({ id, type, title: id, clientId: null, clientNames: [], attendees: ['u_is'], createdBy: 'u_is', start: end - H, end, description: '', meeting: { kind, ...extra } })
const S = setState({
  seq: 1000, sessionUserId: 'u_is', users: [person('u_admin', 'Admin'), person('u_tl', 'TL', 'u_admin'), person('u_is', 'IS', 'u_tl')],
  clients: [], events: [], activities: [], notifications: [], meetingRecordings: [], meetJobsDone: [], meetInvites: [], meetCache: [], recordingPlays: [], settings: {}, meetSettings: {},
})
let bad = 0
const check = (name, ok, got = '') => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'} [${site}] ${name}${ok ? '' : ' · got ' + JSON.stringify(got)}`) }
const add = (e) => { S.events.push(e); return e }
const close = (e) => MT.saveMeetingWrapUp(e, { description: 'Discussed the next steps' })
const recording = (e, extra = {}) => S.meetingRecordings.push({ id: `RC-${e.id}`, source: 'upload', kind: 'recording', eventId: e.id, hidden: null, at: now, ...extra })

const inPerson = add(event('EV-person', 'In-Person Meeting', 'in_person', now - 30 * H))
const video = add(event('EV-video', 'Video Conference', 'one_later', now - 30 * H, { providerId: 'O2O-1', attendance: { client: { joined: true } }, recordingStatus: 'none', noRecording: { by: 'u_is' } }))
for (const [label, e] of [['in person', inPerson], ['1-1 video (with an old "no recording" mark)', video]]) {
  const r = close(e)
  check(`${label}: closing without a recording is refused`, r.ok === false && r.code === 'RECORDING_MISSING', r)
  check(`${label}: shows as missing`, MT.recordingNeed(e) === 'missing', MT.recordingNeed(e))
  check(`${label}: the owner can upload`, MT.canUploadRecording(e) === true)
}
const other = add(event('EV-notes', 'In-Person Meeting', 'in_person', now - 30 * H))
S.meetingRecordings.push({ id: 'RC-notes', source: 'upload', kind: 'notes', eventId: other.id, hidden: null, at: now })
check('notes alone do not unblock closing', close(other).code === 'RECORDING_MISSING')
recording(inPerson); recording(video, { source: 'google', kind: 'video' })
for (const e of [inPerson, video]) { const r = close(e); check(`${e.id}: with a recording it can be closed (transcript and chat not needed)`, r.ok === true, r) }
const noShow = add(event('EV-noshow', 'Video Conference', 'one_later', now - 30 * H, { providerId: 'O2O-2', attendance: { client: { joined: false } }, recordingStatus: 'none' }))
check('no-show needs no recording', MT.recordingNeed(noShow) === 'noshow' && close(noShow).ok === true, MT.recordingNeed(noShow))

// product owner 28 Dec 2026: 1-1 Intro and Portal Training are video event types with the same compulsory recording
for (const type of ['1-1 Intro', 'Portal Training']) {
  const e = add(event(`EV-${type}`, type, 'one_later', now - 30 * H, { providerId: `O2O-${type}`, attendance: { client: { joined: true } }, recordingStatus: 'none' }))
  check(`${type}: closing without a recording is refused`, close(e).code === 'RECORDING_MISSING' && MT.recordingNeed(e) === 'missing', MT.recordingNeed(e))
  recording(e, { source: 'google', kind: 'video' })
  check(`${type}: with a recording it can be closed`, close(e).ok === true)
}

MT.missingRecordingReminders(); MT.missingRecordingReminders()
const sent = (code, id) => S.notifications.filter((n) => n.code === code && n.eventId === id)
check('owner reminded once a day', sent('MEET-NO-RECORDING', other.id).length === 1, sent('MEET-NO-RECORDING', other.id).length)
check('no escalation before 24 + 48 hours', sent('MEET-NO-RECORDING-LATE', other.id).length === 0)
MT.missingRecordingReminders(now + 2 * DAY); MT.missingRecordingReminders(now + 3 * DAY)
const late = sent('MEET-NO-RECORDING-LATE', other.id)
const to = [...new Set(late.flatMap((n) => [n.to].flat()))].sort()
check('senior and Admin told once', JSON.stringify(to) === JSON.stringify(['u_admin', 'u_tl']) && late.length <= 2, { to, n: late.length })

// 1-Many: Admin uploads; the event card stays open until then
const meet = { meetId: 'BM-1', topic: 'Test meet', status: 'ended', start: now - 40 * H, actualEnd: now - 39 * H, duration: 60, createdSite: globalThis.__SITE_KEY, recordingStatus: 'none' }
S.meetCache.push(meet)
S.meetInvites.push({ id: 'INV-1', meetId: meet.meetId, state: 'active', eventId: 'EV-bulk', linkType: 'personal', attendance: { attended: true }, personName: 'A Person' })
const bulk = add({ id: 'EV-bulk', type: 'Bulk Meet', title: meet.topic, bulkMeetId: meet.meetId, attendees: ['u_is'], createdBy: 'u_is', start: meet.start, end: meet.actualEnd, meeting: { kind: 'monthly', meetId: meet.meetId } })
check('1-Many without a recording is missing', MT.recordingNeed(bulk) === 'missing', MT.recordingNeed(bulk))
check('1-Many event does not close itself', MT.monthlyEventClosed(bulk) === false)
check('1-Many: only Admin can upload', MT.canUploadMeetRecording(meet) === false && ((S.sessionUserId = 'u_admin'), MT.canUploadMeetRecording(meet) === true))
S.meetingRecordings.push({ id: 'RC-meet', source: 'zoom', kind: 'video', meetId: meet.meetId, hidden: null, at: now })
check('1-Many with a recording closes', MT.monthlyEventClosed(bulk) === true && MT.recordingNeed(bulk) === 'ok', MT.recordingNeed(bulk))
const empty = { ...meet, meetId: 'BM-2', totalParticipants: 0 }; S.meetCache.push(empty)
check('1-Many with nobody there needs none', MT.meetRecordingNeed(empty) === 'noshow', MT.meetRecordingNeed(empty))

process.exit(bad ? 1 : 0)
