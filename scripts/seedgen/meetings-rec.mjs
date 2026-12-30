// Every meeting must have a recording (product owner, 28 Dec 2026). Run at the end of a website's generator: every past
// record meeting gets its recording and meeting files (the same shapes the site pulls or uploads), the 1-1 ones also go into
// the meeting service's seed, and three recent meetings per website are left without one. 1-Many files are made when the
// meet ends (meets-sim.mjs); only their gaps are made here. Uses its own numbers, so nothing else in the seed moves.
import { meetingKind } from '../../packages/core-ui/src/meet/rules.js'
import { RECORDING_KINDS } from '../../packages/core-ui/src/meet/recording.js'
import { makeMeetingFiles } from '../../packages/core-ui/src/meet/files.js'

const MIN = 60000
const H = 60 * MIN
const DAY = 24 * H
const IST = 5.5 * H

export function seedMeetingRecords({ S, FAKE, site, now }) {
  const P = site === 'prospect' ? 'P' : 'I'
  const stage = site === 'prospect' ? 'Prospect' : 'Investor' // not Leads: the link step may register them
  const db = FAKE.meetDb()
  let seed = site === 'prospect' ? 41 : 83
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1))
  const pick = (a) => a[Math.floor(rnd() * a.length)]
  const user = (id) => S.users.find((u) => u.id === id)
  const nameOf = (m) => `${m.first_name} ${m.last_name || ''}`.trim()
  const emailOf = (m) => m?.email || m?.contacts?.find((k) => k.email)?.email || `${String(m?.first_name || 'client').toLowerCase()}@mail.example`
  let providers = 0; let media = 0
  const stats = { oneToOne: 0, inPerson: 0, missing: 0, noShow: 0 }
  const row = (x) => S.meetingRecordings.push({ id: S.nextId('RC'), hidden: null, uploadedBy: null, ...x })

  /** A 1-1 on Google Meet: attendance on the event, the meeting and its files in the service seed, and the site's rows. */
  function video(e, c, { noShow = false, noRecording = false, omit = [] } = {}) {
    const m = c.members.find((x) => x.key === e.meeting?.clientMemberKey) || c.members[0]
    const duration = Math.max(15, Math.round((e.end - e.start) / MIN))
    const actualStart = e.start + int(0, 3) * MIN; const actualEnd = Math.min(actualStart + (noShow ? 10 : duration + int(-4, 6)) * MIN, now - MIN)
    const after = (min) => Math.min(actualEnd + min * MIN, now) // a meeting that has only just ended: nothing is dated ahead
    const length = Math.round((actualEnd - actualStart) / MIN)
    const providerId = `O2O-SEED-${P}-${++providers}`
    const meetLink = `https://meet.example/${P.toLowerCase()}sd-${String(1000 + providers)}-rec`
    const internal = Object.fromEntries(e.attendees.map((id, i) => [id, i === 0 ? length : int(Math.max(5, length - 8), length)]))
    const client = noShow ? { joined: false, minutes: 0, match: null } : { joined: true, minutes: length - int(0, 4), rejoins: 0, match: 'email' }
    const organiser = user(e.createdBy)
    const recordings = noShow || noRecording ? [] : [{ id: `REC-${providerId}`, mediaType: 'video', duration: length * 60, createdAt: after(30), transcript: !omit.includes('transcript') }]
    const files = recordings.length ? makeMeetingFiles({ source: 'google', topic: e.title, host: organiser?.name || 'Host', people: [nameOf(m)], durationSec: length * 60, key: providerId, omit })
      .map((f, i) => ({ id: `FILE-${providerId}-${i + 1}`, ...f, version: 1, createdAt: after(45),...(f.mediaType ? { duration: length * 60 } : {}) })) : []
    e.meeting = { kind: 'one_later', providerId, meetLink, clientMemberKey: m.key, memberKeys: [m.key], sendClientInvite: false, duration,
      attendance: { actualStart, actualEnd, length, internal, client }, recordingStatus: recordings.length ? 'ready' : 'none' }
    const participants = [...e.attendees.map((id) => ({ email: user(id)?.email, displayName: user(id)?.name, sessions: [{ join: actualStart, leave: actualStart + internal[id] * MIN }] })),
      ...(noShow ? [] : [{ email: emailOf(m), displayName: nameOf(m), sessions: [{ join: actualStart, leave: actualStart + client.minutes * MIN }] }])]
    db.oneToOnes.push({ providerId, site, title: e.title, start: e.start, duration, organiser: organiser?.email, internalAttendeeEmails: e.attendees.slice(1).map((id) => user(id)?.email).filter(Boolean),
      clientEmail: emailOf(m), sendClientInvite: false, meetLink, status: 'ended', createdAt: e.createdAt, actualStart, actualEnd, participants, recordings, files,
      calendarInvites: e.attendees.map((id) => user(id)?.email), coHosts: e.attendees.map((id) => user(id)?.email), recordingPlanned: recordings.length > 0 })
    for (const x of recordings) row({ source: 'google', kind: 'video', name: 'Recording.mp4', size: length * 6_000_000, version: 1, eventId: e.id, providerRecordingId: x.id, mediaType: 'video', duration: x.duration, at: x.createdAt, transcript: x.transcript ? { available: true, playbackId: `${x.id}-T` } : null })
    for (const f of files) row({ source: 'google', eventId: e.id, providerRecordingId: f.id, kind: f.kind, name: f.name, mime: f.mime, size: f.size, mediaType: f.mediaType || null, duration: f.duration || null, version: 1, at: f.createdAt })
    if (noShow) stats.noShow++
    else stats.oneToOne++
  }

  /** An in-person meeting: the owner uploads the recording, sometimes with notes. */
  function inPerson(e, { noRecording = false } = {}) {
    e.meeting = { ...(e.meeting || {}), kind: 'in_person' }
    stats.inPerson++
    if (noRecording) return
    const duration = Math.round((e.end - e.start) / 1000)
    row({ source: 'upload', kind: 'recording', eventId: e.id, mediaId: `MEDIA-SEED-${P}-${++media}`, mediaType: 'audio', duration, size: duration * 16000, name: 'meeting-recording.wav', version: 1, uploadedBy: e.createdBy, at: Math.min(e.end + int(1, 5) * H, now - H) })
    if (rnd() < 0.3) {
      const text = `Notes: ${e.title}\n\n- Discussed the current product mix and the next steps.\n- ${pick(['Share the fact sheets this week.', 'Follow up on pending documents.', 'Fix a portal walk-through next week.'])}\n`
      row({ source: 'upload', kind: 'notes', eventId: e.id, name: 'Meeting notes.txt', mime: 'text/plain', size: text.length, text, version: 1, uploadedBy: e.createdBy, at: Math.min(e.end + 6 * H, now - H) })
    }
  }

  function addEvent(type, c, owner, start, minutes) {
    const e = { id: S.nextId('EV'), clientId: c.id, type, title: `${type === 'In-Person Meeting' ? 'Meeting at the office of' : type === 'Video Conference' ? '1-1 with' : `${type} with`} ${nameOf(c.members[0])}`, allDay: false, start, end: start + minutes * MIN, clientNames: [nameOf(c.members[0])], attendees: [owner.id], description: '', createdBy: owner.id, createdAt: start - int(1, 6) * DAY, reminders: [15] }
    S.events.push(e)
    S.activities.push({ id: S.nextId('A'), clientId: c.id, at: e.createdAt, actor: owner.id, type: 'event', text: `scheduled the meeting "${e.title}"`, eventId: e.id })
    return e
  }
  const owners = S.users.filter((u) => u.role === 'IS' && u.active !== false)
  const clientsOf = (u) => S.clients.filter((c) => c.stage === stage && c.assignedTo === u.id && c.members?.length)
  /** A working-day office-hours start (IST) at or before `t`. */
  const office = (t) => {
    let x = Math.floor(t / (30 * MIN)) * 30 * MIN
    for (;;) { const d = new Date(x + IST); if (d.getUTCDay() !== 0 && d.getUTCHours() >= 10 && d.getUTCHours() < 18) return x; x -= 30 * MIN }
  }

  // ---- 1. meetings the generator already made (Registered: the 1-1 Intro and Portal Training events)
  const past = S.events.filter((e) => !e.cancelled && e.clientId && e.end <= now && RECORDING_KINDS.includes(meetingKind(e)))
  for (const e of past) {
    const c = S.clientById(e.clientId)
    if (meetingKind(e) === 'in_person') inPerson(e)
    else video(e, c)
  }

  // ---- 2. past 1-1 and in-person meetings, spread over the last two months
  const plan = site === 'prospect' ? [...Array(14).fill('video'), ...Array(10).fill('in_person')] : Array(10).fill('in_person')
  const withClients = owners.filter((u) => clientsOf(u).length)
  // product owner 28 Dec 2026: 1-1 Intro is for registered BAs only, so prospects get none; rarely a Portal Training. The
  // registered BAs' 1-1 Intros and Portal Trainings are made with their checklist (onboarding-sim.mjs).
  const typeAt = site === 'prospect' ? { 8: 'Portal Training' } : {}
  plan.forEach((kind, i) => {
    const owner = withClients[(i * 3 + 1) % withClients.length]
    const c = pick(clientsOf(owner))
    const start = office(now - int(4, 55) * DAY - int(0, 7) * H)
    if (kind === 'video') video(addEvent(typeAt[i] || 'Video Conference', c, owner, start, 30), c, { noShow: i === 3 || i === 9, omit: i === 5 ? ['transcript'] : i === 7 ? ['notes'] : [] })
    else inPerson(addEvent('In-Person Meeting', c, owner, start, pick([30, 45, 60])))
  })

  // ---- 3. recent gaps: three meetings that ended within the last two days have no recording; one 1-1 still awaits its transcript
  const first = withClients.find((u) => u.id === 'u_is1') || withClients[0]
  const second = withClients.find((u) => u.id === 'u_is2') || withClients[1]
  let t = now - 25 * H
  for (const [kind, owner] of [['in_person', first], ['video', first], ['in_person', second]]) {
    const start = office(t - 45 * MIN); t = start - 45 * MIN
    const c = pick(clientsOf(owner))
    if (kind === 'video') video(addEvent('Video Conference', c, owner, start, 30), c, { noRecording: true })
    else inPerson(addEvent('In-Person Meeting', c, owner, start, 30), { noRecording: true })
    stats.missing++
  }
  { const c = pick(clientsOf(second)); video(addEvent('Video Conference', c, second, office(now - 52 * H), 30), c, { omit: ['transcript'] }) }

  // ---- 4. 1-Many gaps: the latest ended meet of this website lacks one file (still "not received")
  const meet = db.meets.filter((m) => m.createdSite === site && m.status === 'ended').sort((a, b) => b.start - a.start)[0]
  if (meet?.files) {
    const drop = site === 'prospect' ? ['summary'] : ['transcript', 'captions']
    const gone = new Set(meet.files.filter((f) => drop.includes(f.kind)).map((f) => f.id))
    meet.files = meet.files.filter((f) => !gone.has(f.id))
    if (drop.includes('transcript')) { meet.recordings.forEach((x) => { x.transcript = false }) }
    S.meetingRecordings = S.meetingRecordings.filter((r) => !gone.has(r.providerRecordingId))
    if (drop.includes('transcript')) for (const r of S.meetingRecordings) if (r.meetId === meet.meetId && r.transcript) r.transcript = null
  }
  S.activities.sort((a, b) => a.at - b.at)
  return stats
}
