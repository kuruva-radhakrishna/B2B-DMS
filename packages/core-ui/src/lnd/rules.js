// L&D module: constants and pure rules (B2B_08 L&D Module; rules LND-001..009). Nothing here reads a store.
// Shared by both websites; each website connects it to its own data in services/lnd.js (see ./service.js).

export const HOUR = 3600000
export const DAY = 86400000

export const LND_ROLES = ['LND', 'LNDL'] // L&D Trainer, L&D Lead (stored role values)
export const LND_ROLE_LABEL = { LND: 'L&D Trainer', LNDL: 'L&D Lead' }
export const isLndRole = (role) => LND_ROLES.includes(role)

export const LND_SWITCH = 'lnd_manage' // "Manage L&D content & Tracks" (B2B_08 §1.2)

// ---- content (B2B_08 §3; 28 Dec 2026: documents and links in the Document Repository, tests in Quiz)
export const ITEM_AUDIENCES = ['Unregistered', 'Registered', 'Internal']
export const CATEGORIES = ['Exam Prep', 'Product', 'Portal and Process', 'Regulation and Compliance', 'Sales Skills', 'Market'] // [TO CONFIRM] list
export const LND_PRODUCTS = ['MF Equity/Hybrid', 'MF Debt', 'MF SIF', 'MF Gift City', 'FD', 'RBI Bond', 'Capital Gain Bond', 'NCD', 'AIF', 'PMS', 'Secondary Bonds', 'Stocks', 'Insurance GI', 'Insurance HI', 'Insurance LI'] // last 7: product owner 29 Dec 2026
export const LND_LANGUAGES = ['English', 'Hindi', 'Marathi', 'Gujarati', 'Bengali', 'Tamil', 'Telugu', 'Kannada', 'Punjabi', 'Urdu', 'Odia']
export const DEFAULT_ATTEMPTS = 3 // [TO CONFIRM]
export const LINK_CHECK_DAYS = 7 // B2B_08 §3.9
export const VALID_WARN_DAYS = 7 // N-L08

// ---- Tracks (B2B_08 §4, §5)
export const SERVERS = ['Unregistered', 'Registered']
// product owner 29 Dec 2026: every kind of step, with where its content comes from. 'Link' is a link saved in the Document
// Repository; 'External Link' is any web page typed on the step; 'External Test' is a test on another website (we cannot
// see it, so the person taps Done and sends the score).
export const STEP_KINDS = ['Document', 'Link', 'External Link', 'Quiz', 'Mock Test', 'External Test', '1-1 Session', '1-Many Session']
export const OWN_TESTS = ['Quiz', 'Mock Test'] // our quiz system reports attempts and scores itself: never ask"have you taken it?"
export const SCORED = [...OWN_TESTS, 'External Test']
export const TRACK_STATUSES = ['Draft', 'Published', 'Paused', 'Archived']
export const WHO_MAY_ENROL = [{ value: 'lnd-owners', label: 'L&D and record owners' }, { value: 'lnd', label: 'L&D only' }]
export const NOT_PASSED_MODES = [{ value: 'Retake', label: 'Retake' }, { value: 'Continue', label: 'Continue anyway' }]

// ---- Enrolments (B2B_08 §6.7) and steps
export const ENROLMENT_STATUSES = ['Active', 'Waiting for help', 'Paused', 'Completed', 'Ended', 'Opted out', 'Moved']
export const OPEN_STATUSES = ['Active', 'Waiting for help', 'Paused'] // the person is still on the track
export const STEP_STATUSES = ['Not sent', 'Sent', 'Opened', 'Awaiting reply', 'Awaiting score', 'More time asked', 'Completed', 'Not passed', 'Skipped']
export const DONE_STEP = ['Completed', 'Not passed', 'Skipped'] // a step that no longer holds the journey
export const END_REASONS = ['Person asked to stop', 'Not suitable', 'Duplicate', 'Track retired', 'Other']

// ---- Quick replies (LND-005)
export const REPLY_YES = 'Yes, send next'
export const REPLY_MORE = 'Need more time'
export const REPLY_HELP = 'Need help'
export const QUICK_ALL = [REPLY_YES, REPLY_MORE, REPLY_HELP]
export const QUICK_TEST = [REPLY_MORE, REPLY_HELP]
export const REPLY_DONE = 'Done'
export const QUICK_EXT = [REPLY_DONE, REPLY_MORE, REPLY_HELP] // an External Test step and its reminder

// ---- What each kind of step is (product owner 29 Dec 2026). One place for the editor, the messages and the engine.
//   source   where the content comes from: 'doc' / 'link' (Document Repository), 'url' (typed on the step), 'quiz' (Quiz), 'meet' (a 1-Many meet)
//   done     the button that finishes the step (null: the system finishes it - test system score, Zoom attendance)
//   more     "Need more time" offered by default
//   remind   the reminder's default words ({step} = the step title); "Hi <name>," goes in front
export const KIND_INFO = {
  Document: { icon: 'lucide-file-text', source: 'doc', done: REPLY_YES, more: true, verb: 'read it', about: 'A file from the Document Repository. It is attached to the WhatsApp message.', remind: 'have you had a chance to read {step}? Tap "Yes, send next" once you have.' },
  Link: { icon: 'lucide-link', source: 'link', done: REPLY_YES, more: true, verb: 'gone through it', about: 'A link saved in the Document Repository, such as a video or a page on our website.', remind: 'have you had a chance to go through {step}? Tap "Yes, send next" once you have.' },
  'External Link': { icon: 'lucide-external-link', source: 'url', done: REPLY_YES, more: true, verb: 'gone through it', about: 'Any web page, typed here, such as a page on the AMFI or NISM website.', remind: 'have you had a chance to go through {step}? Tap "Yes, send next" once you have.' },
  Quiz: { icon: 'lucide-list-checks', source: 'quiz', done: null, more: true, about: 'A quiz from Quiz. Our test system tells us when it is taken and the score, so the person is never asked.', remind: 'a quick reminder: {step} is waiting for you.' },
  'Mock Test': { icon: 'lucide-timer', source: 'quiz', done: null, more: true, about: 'A full mock test from Quiz. Our test system tells us when it is taken and the score, so the person is never asked.', remind: 'a quick reminder: {step} is waiting for you.' },
  'External Test': { icon: 'lucide-clipboard-check', source: 'url', done: REPLY_DONE, more: true, about: 'A test on another website. We cannot see it, so the person taps "Done" and replies with the score.', remind: 'have you taken {step}? Once you have, tap "Done" and send us your score.' },
  // product owner 29 Dec 2026: a track is for one BA, so a step can be a one-on-one session with their RM. The person is told
  // the RM will call to fix a time (no buttons, no reminders); the RM gets a task, and completing it completes the step.
  '1-1 Session': { icon: 'lucide-user-round', source: 'rm', done: null, more: false, help: false, about: 'A one-on-one session with the RM. The RM gets a task to hold it; the step is done when the RM completes the task.', remind: '' },
  '1-Many Session': { icon: 'lucide-users', source: 'meet', done: null, more: false, about: 'A live 1-Many session on Zoom. It is complete when Zoom reports that the person attended.', remind: 'a reminder about our live session "{step}". Do register if you have not yet.' },
}
export const isScored = (kind) => SCORED.includes(kind)
/** The buttons a step's messages carry: its finishing button (if any), then the ones the track builder ticked. */
export function quickOf(def) {
  const k = KIND_INFO[def?.kind] || {}
  const b = def?.buttons || {}
  if (k.source === 'rm') return [] // 1-1 Session: the RM calls; nothing for the person to tap
  return [k.done, (b.more ?? k.more) ? REPLY_MORE : null, (b.help ?? true) ? REPLY_HELP : null].filter(Boolean)
}
/** A step's settings with the defaults filled in (older steps kept their reminder in promptDays / prompt). */
export function stepCfg(def, st = LND_DEFAULTS) {
  const k = KIND_INFO[def?.kind] || {}
  const r = def?.reminder || {}
  const num = (v, dflt) => (v === '' || v == null || Number.isNaN(Number(v)) ? dflt : Math.max(0, Number(v)))
  const own = OWN_TESTS.includes(def?.kind)
  return {
    info: k, done: k.done || null, quick: quickOf(def),
    remOn: k.source === 'rm' ? false : r.on ?? true,
    remDays: num(r.days, num(def?.promptDays, own ? st.testPromptDays : st.promptDays)) || 1,
    remText: String(r.text ?? def?.prompt ?? '').trim(),
    repeatDays: num(r.repeatDays, Math.max(1, Math.round(st.unansweredHours / 24))) || 1,
    max: num(r.max, 2),
    moreDays: num(def?.moreTimeDays, st.moreTimeDays) || 1,
    noShowLimit: num(def?.noShowLimit, st.noShowLimit) || 1,
    holdDays: num(def?.holdDays, 3) || 1, // 1-1 Session: the RM's task is due this many days after the step goes
  }
}

// ---- Approved WhatsApp templates, one per role (B2B_08 §6.4). Names stand in for the Meta-approved ones Admin maps.
export const TRACK_TEMPLATES = {
  welcome: { name: 'lnd_welcome_step_v1', quick: [] },
  step: { name: 'lnd_step_v1', quick: [] },
  prompt: { name: 'lnd_prompt_v1', quick: QUICK_ALL },
  testPrompt: { name: 'lnd_prompt_v1', quick: QUICK_TEST },
  reprompt: { name: 'lnd_reprompt_v1', quick: QUICK_ALL },
  result: { name: 'lnd_test_result_v1', quick: [] },
  completed: { name: 'lnd_completed_v1', quick: [] },
  // product owner 28 Dec 2026: after 'Yes, send next', when the next step has a delay, the person is told when it comes [draft – for Meta approval]
  nextOn: { name: 'lnd_next_step_date_v1', quick: [] },
  // product owner 28 Dec 2026: every button the person taps gets an answer at once [drafts – for Meta approval]
  moreTime: { name: 'lnd_more_time_ack_v1', quick: [] },
  testNudge: { name: 'lnd_test_reminder_v1', quick: [REPLY_MORE, REPLY_HELP] }, // our own test not tried yet: a nudge with the link, not a question
  extPrompt: { name: 'lnd_external_test_prompt_v1', quick: [REPLY_DONE, REPLY_MORE, REPLY_HELP] },
  scoreAsk: { name: 'lnd_score_ask_v1', quick: [] }, // after Done on an External Test: the score, as a number
  helpAck: { name: 'lnd_help_ack_v1', quick: [] },
  sessionReminder: { name: 'lnd_session_reminder_v1', quick: [] }, // [draft – for Meta approval]
  autoScore: { name: 'lnd_test_auto_score_v1', quick: [] }, // "Done" typed on our own test: the score comes by itself [draft – for Meta approval]
  stopped: { name: 'lnd_track_stopped_v1', quick: [] },
  oneToOne: { name: 'lnd_one_to_one_session_v1', quick: [] }, // 1-1 Session step: "your RM will call you to fix a time" [draft – for Meta approval]
}

export const LND_DEFAULTS = {
  quietFrom: 9, quietTo: 20, // quiet hours: send only 9 AM to 8 PM IST (LND-005), Admin can change
  unansweredHours: 48, // a prompt with no answer for 48 hours (LND-006) [TO CONFIRM]
  moreTimeDays: 2, // "Need more time": same prompt again after 2 days [TO CONFIRM]
  testPromptDays: 3, // a test step with no attempt after 3 days [TO CONFIRM]
  promptDays: 2, // product owner 28 Dec 2026: a Document / External Link step's question goes as its own message 2 days after the step (each step can set its own 'Ask after')
  noShowLimit: 2, // two No-shows on a 1-Many session step [TO CONFIRM]
  batchMax: 200, // people per enrol action [TO CONFIRM]
  dueHour: 19, // escalation task due: end of the next working day, 7 PM IST [TO CONFIRM]
}
export const lndSettingsOf = (s) => ({ ...LND_DEFAULTS, ...(s || {}) })

// ---- Product update subscriptions (B2B_08 §11)
export const SUB_STATUSES = ['Subscribed', 'Unsubscribed']
export const SUB_SOURCES = ['Call', 'WhatsApp reply', 'Meet registration page', 'Learning track'] // [TO CONFIRM] sources list

// ---------------------------------------------------------------- pure helpers
/** Is `t` inside the send window (quiet hours 9 AM to 8 PM IST, every day)? The browser's local time is shown as IST. */
export function inSendWindow(t, st = LND_DEFAULTS) {
  const h = new Date(t).getHours()
  return h >= st.quietFrom && h < st.quietTo
}
/** The next moment a quiet-hours-bound message may go: `t` itself inside the window, else 9 AM (today or tomorrow). */
export function nextSendTime(t, st = LND_DEFAULTS) {
  if (inSendWindow(t, st)) return t
  const d = new Date(t)
  if (d.getHours() >= st.quietTo) d.setDate(d.getDate() + 1)
  d.setHours(st.quietFrom, 0, 0, 0)
  return d.getTime()
}
/** End of the next working day (Mon-Sat), 7 PM: the due time of an escalation task (OQ-33). */
export function nextWorkingDayDue(t, st = LND_DEFAULTS) {
  const d = new Date(t); d.setDate(d.getDate() + 1)
  while (d.getDay() === 0) d.setDate(d.getDate() + 1) // Sunday is not a working day
  d.setHours(st.dueHour, 0, 0, 0)
  return d.getTime()
}
export const stepDone = (s) => DONE_STEP.includes(s.status)
/** Share of steps completed (derived, never stored: GEN-017). */
export function progressOf(en) {
  const total = en.steps.length || 1
  const done = en.steps.filter(stepDone).length
  return { done, total, pct: Math.round((done / total) * 100) }
}
/** Index of the step the person is on (the first not done), or -1 when every step is done. */
export const currentIndex = (en) => en.steps.findIndex((s) => !stepDone(s))
export const bestScore = (s) => (s.attempts?.length ? Math.max(...s.attempts.map((a) => a.score)) : null)
export const isOutOfDate = (item, t) => !!(item.validTill && item.validTill < t)
/** Total duration if every step is completed the day it is sent ("about 14 days"). */
export const trackDays = (steps) => steps.reduce((n, s) => n + (Number(s.delayDays) || 0), 0)

export const ENROL_TONE = { Active: 'blue', 'Waiting for help': 'amber', Paused: 'gray', Completed: 'green', Ended: 'gray', 'Opted out': 'red', Moved: 'violet' }
export const STEP_TONE = { 'Not sent': 'gray', Scheduled: 'blue', Sent: 'blue', Opened: 'blue', 'Awaiting reply': 'amber', 'More time asked': 'amber', 'Awaiting score': 'amber', Completed: 'green', 'Not passed': 'red', Skipped: 'gray' }
export const TRACK_TONE = { Draft: 'gray', Published: 'green', Paused: 'amber', Archived: 'gray' }
