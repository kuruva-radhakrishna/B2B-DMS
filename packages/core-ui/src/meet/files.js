// "Meeting files" (product owner, 28 Dec 2026): everything the meeting service gives for a meeting is kept with its
// recording, in the same store (meetingRecordings), one row per file with its kind. Pure code and no data; used by both
// websites, by the simulator (services/meet-sim) and by the seed generator, so all three make the same file sets.
// Only the video (in person: the uploaded recording) is compulsory; see recording.js.

export const PROVIDER = { zoom: 'Zoom', google: 'Google Meet', upload: 'Uploaded' }
const LABEL = { video: 'Video recording', recording: 'Recording', video_speaker: 'Active speaker video', video_gallery: 'Gallery view video', audio: 'Audio only', transcript: 'Transcript', captions: 'Closed captions', chat: 'Chat log', summary: 'AI Companion summary', notes: 'Notes', polls: 'Poll results', qa: 'Q&A report', participants: 'Participant report', attendance: 'Attendance report', document: 'Other file' }
export const fileLabel = (f) => (f?.kind === 'notes' ? (f.source === 'google' ? 'Gemini notes' : 'Notes or minutes') : LABEL[f?.kind || 'video'] || 'File')
/** The compulsory item itself; every other kind is an extra file. (Rows from before 28 Dec 2026 have no kind.) */
export const isMainRecording = (f) => !f.kind || f.kind === 'video' || f.kind === 'recording'
/** What a video meeting normally gives besides the video, by service. Polls and Q&A only when used. */
// Zoom Pro account (product owner, 30 Dec 2026): no AI Companion, so no meeting summary from Zoom
export const EXPECTED_FILES = { zoom: ['transcript', 'chat'], google: ['transcript', 'notes', 'chat'] }
/** Kinds no longer kept (28 Dec 2026: one video only); rows of these kinds stored earlier are not shown. */
export const DROPPED_KINDS = ['video_speaker', 'video_gallery', 'audio', 'captions', 'summary'] // summary: Zoom Pro has no AI Companion (30 Dec 2026)
/** Expected for every video meeting: shown as awaited and reminded about, never blocking. */
export const AWAITED_FILES = ['transcript', 'chat']
export const FILE_AWAIT_DAYS = 7

const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const clock = (sec) => `${String(Math.floor(sec / 3600)).padStart(2, '0')}:${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

const MANY_LINES = [
  'Good evening, everyone, and welcome to {topic}. We will start in a minute.',
  'Today we cover three things, and we keep the last part for your questions.',
  'First, the background: why {topic} matters for your business this quarter.',
  'Second, a worked example with real numbers, step by step.',
  'Please note the documents needed; the list will reach you through your relationship manager.',
  'Third, what to tell your clients, and what not to promise.',
  'We have a few questions in the chat, let us take them now.',
  'Thank you for joining. Your relationship manager will call you this week.',
]
const ONE_LINES = [
  'Good to meet you. Today we will talk about {topic}.',
  'Thank you. I mainly wanted to understand how to get started.',
  'Sure. Let me share my screen and walk you through the portal.',
  'Where do I see the transactions of my own clients?',
  'Under the business tab; you can filter by month and by product.',
  'That is clear. Can you send me the document list?',
  'I will send it today, and we can speak again next week.',
  'Perfect, thank you for the time.',
]
/**
 * The extra files of one video meeting (the video itself is listed separately).
 *   source 'zoom' | 'google' · topic · host · people (names who spoke or wrote) · durationSec · key (stable seed) ·
 *   omit: kinds the service did not send
 * -> [{ kind, name, mime, mediaType?, size, text? }]
 */
export function makeMeetingFiles({ source, topic, host, people = [], durationSec, key, omit = [] }) {
  const h = hash(key); const many = source === 'zoom'
  const others = people.filter((p) => p && p !== host)
  const guest = (i) => others[(h + i) % Math.max(1, others.length)] || 'Guest'
  const speaker = (i) => (many ? (i === 6 ? guest(0) : host) : i % 2 ? guest(0) : host)
  const lines = (many ? MANY_LINES : ONE_LINES).map((t, i, all) => ({ at: Math.round((durationSec * (i + 0.15)) / all.length), who: speaker(i), text: t.replace('{topic}', topic) }))
  const vtt = (named) => ['WEBVTT', '', ...lines.flatMap((l, i) => [String(i + 1), `${clock(l.at)}.000 --> ${clock(l.at + 7)}.000`, named ? `${l.who}: ${l.text}` : l.text, ''])].join('\n')
  const chat = (many
    ? [[60, guest(1), 'Good evening, audio and screen are clear.'], [durationSec * 0.45, guest(2), 'Can we get the document list after the session?'], [durationSec * 0.47, host, 'Yes, your relationship manager will share it.'], [durationSec * 0.8, guest(3), 'Is there a recording we can watch again?']]
    : [[90, guest(0), 'I can hear you now.'], [durationSec * 0.5, host, 'Sharing the portal link and the document list here.'], [durationSec * 0.7, guest(0), 'Received, thank you.']]
  ).map(([at, who, text]) => `${clock(at)} ${who}: ${text}`).join('\n')
  const summary = [`${many ? 'Meeting summary' : 'Meeting notes'}: ${topic}`, '', 'Key points',
    many ? `- The session covered the background to ${topic} and a worked example.` : `- Walked through ${topic} and the portal screens.`,
    many ? '- Questions were about documents, timelines and what to tell clients.' : `- ${guest(0)} asked where to see transactions of own clients.`,
    '', 'Action items',
    many ? '- Relationship managers to share the document list with attendees.' : `- ${host} to send the document list to ${guest(0)}.`,
    many ? '- Call attendees within the follow-up window.' : '- Speak again next week.'].join('\n')
  const base = `${topic} - `.replace(/[\\/:*?"<>|]/g, ' ')
  const text = (kind, ext, mime, body) => ({ kind, name: `${base}${fileLabelFor(kind, source)}.${ext}`, mime, size: body.length, text: body })
  const out = []
  // one video only (product owner, 28 Dec 2026): the recording itself (active speaker) is listed separately; no extra speaker,
  // gallery or audio-only copies and no closed captions (the transcript has the same words)
  out.push(many ? text('transcript', 'vtt', 'text/vtt', vtt(true)) : text('transcript', 'txt', 'text/plain', lines.map((l) => `${l.who}: ${l.text}`).join('\n')))
  if (!many) out[out.length - 1] = text('transcript', 'vtt', 'text/vtt', vtt(true)) // Google's transcript document, timed for the player
  out.push(text('chat', 'txt', 'text/plain', chat))
  if (!many) out.push(text('notes', 'txt', 'text/plain', summary)) // Google's Gemini notes; Zoom Pro gives no summary (30 Dec 2026)
  if (many ? h % 2 === 0 : h % 9 === 0) out.push(text('polls', 'csv', 'text/csv', ['Question,Answer,Votes', `Was ${topic.replace(/,/g, ' ')} useful?,Yes,${8 + (h % 20)}`, `,Partly,${2 + (h % 5)}`, ',No,1'].join('\n')))
  if (many ? h % 3 === 0 : h % 11 === 0) out.push(text('qa', 'csv', 'text/csv', ['Asked by,Question,Answered by', `${guest(2)},Which documents are needed?,${host}`, `${guest(3)},Will the recording be shared?,${host}`].join('\n')))
  return out.filter((f) => !omit.includes(f.kind))
}
const fileLabelFor = (kind, source) => fileLabel({ kind, source })
