// The WhatsApp messages of a learning track (product owner 29 Dec 2026: one copy of the wording, used to send AND to
// preview - in the step editor before anything is sent, and on an enrolment). Pure: no store. The service hands in the
// person's first name, the RM's name and the links; the editor hands in a sample name.
//
// Every message is an approved template; the words a track builder writes (step title, description, reminder words) are
// its variables. The buttons are the step's own (rules.js quickOf): each combination is its own approved variant.
import { KIND_INFO, OWN_TESTS, REPLY_YES, REPLY_DONE, REPLY_MORE, REPLY_HELP, TRACK_TEMPLATES, stepCfg } from './rules.js'

const lower = (s) => String(s || '').replace(/^(?!I\b)./, (ch) => ch.toLowerCase())
const fillStep = (text, def) => String(text || '').replaceAll('{step}', def.title || 'this step')
/** "Need more time or some help? Tap a button below." for the buttons the step carries besides its finishing one. */
function buttonsLine(quick) {
  const more = quick.includes(REPLY_MORE); const help = quick.includes(REPLY_HELP)
  if (more && help) return 'Need more time or some help? Just tap a button below.'
  if (more) return 'Need more time? Just tap the button below.'
  if (help) return 'Need some help? Just tap the button below.'
  return ''
}
/** The session line: its name, the next date when known, and where to register. */
function sessionLine(def, session, link) {
  const when = session?.next ? ` Next session: ${dateTime(session.next)}.` : ''
  return `Join our live session "${session?.title || def.title}".${when}\nRegister here: ${link}`
}
export const dateTime = (t) => `${new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true }).toLowerCase()}`
/** What the step gives, in one or two lines (a Document's file is attached, so it needs no line). */
function contentLine(def, link, session, rm = 'your RM') {
  const k = KIND_INFO[def.kind] || {}
  if (k.source === 'doc') return ''
  if (k.source === 'rm') return `${rm.replace(/^your/, 'Your')} will call you to fix a time for a one-on-one session.`
  if (k.source === 'meet') return sessionLine(def, session, link)
  if (k.source === 'link' || def.kind === 'External Link') return `Open it here: ${link}`
  return `Take the test here: ${link}\nYou pass with ${def.passScore ?? '?'}% or more.`
}
/** What to do when finished, in the person's words. */
function actionLine(def) {
  const k = KIND_INFO[def.kind] || {}
  if (k.done === REPLY_YES) return `When you have ${k.verb || 'finished'}, tap "${REPLY_YES}".`
  if (k.done === REPLY_DONE) return `Once you have taken it, tap "${REPLY_DONE}" and send us your score.`
  if (OWN_TESTS.includes(def.kind)) return def.ifNotPassed === 'Continue' ? 'Your result reaches us by itself, so there is nothing to reply. The next step follows once you finish.' : 'Your result reaches us by itself, so there is nothing to reply. The next step follows once you pass.'
  if (def.kind === '1-Many Session') return 'Your attendance is recorded by itself, and the next step follows after the session.'
  return ''
}
/** Lines of a message: '' is a blank line, null / undefined / false are left out; never two blank lines in a row. */
const join = (...parts) => parts.filter((x) => x != null && x !== false).join('\n').replace(/\n{3,}/g, '\n\n').trim()
const opt = (x) => (x ? x : null) // an optional line

/**
 * The step itself. track: { title, description }; i / n: its place; name: first name; link: the content link;
 * session: { title, next } for a 1-Many step; doc: the attachment, if any.
 */
export function stepMessage({ track, def, i, n, name, link, session, doc = null, st, rm }) {
  const c = stepCfg(def, st)
  const head = i === 0
    ? join(`Hi ${name}, welcome to ${track.title}!`, opt(track.description), '', `Your first step (1 of ${n}): ${def.title}`)
    : `Hi ${name}, here is your next step (${i + 1} of ${n}): ${def.title}`
  const body = join(head, opt(def.description), '', opt(contentLine(def, link, session, rm)), '', opt(actionLine(def)), opt(buttonsLine(c.quick)))
  return { template: i === 0 ? TRACK_TEMPLATES.welcome : TRACK_TEMPLATES.step, body, quick: c.quick, doc }
}
/** The reminder when nothing came back (again: a later reminder). Null when the step has no reminder. */
export function reminderMessage({ def, name, link, session, again = false, st }) {
  const c = stepCfg(def, st); const k = c.info
  const words = fillStep(c.remText || k.remind || 'have you completed {step}?', def)
  const template = OWN_TESTS.includes(def.kind) ? TRACK_TEMPLATES.testNudge : def.kind === 'External Test' ? TRACK_TEMPLATES.extPrompt : def.kind === '1-Many Session' ? TRACK_TEMPLATES.sessionReminder : again ? TRACK_TEMPLATES.reprompt : TRACK_TEMPLATES.prompt
  // a session reminder already names the session: it adds only when and where to register
  const extra = k.source === 'doc' ? '' : k.source === 'meet' ? join(session?.next ? `Next session: ${dateTime(session.next)}.` : null, `Register here: ${link}`) : contentLine(def, link, session)
  return { template, body: join(`Hi ${name}, ${lower(words)}`, opt(extra), opt(buttonsLine(c.quick.filter((b) => b !== c.done)))), quick: c.quick }
}
/** "Need more time": the answer at once - no date, what to do when ready (product owner 29 Dec 2026). */
export function moreTimeAck({ def, name, link }) {
  const k = KIND_INFO[def.kind] || {}
  const ready = k.done === REPLY_YES ? { line: `Whenever you are ready, tap "${REPLY_YES}".`, quick: [REPLY_YES] }
    : k.done === REPLY_DONE ? { line: `Once you have taken it, tap "${REPLY_DONE}" and send us your score.`, quick: [REPLY_DONE] }
      : OWN_TESTS.includes(def.kind) ? { line: `Take the test whenever you are ready: ${link}`, quick: [] } : { line: '', quick: [] }
  return { template: TRACK_TEMPLATES.moreTime, body: join(`No problem, ${name}, take your time with ${def.title}.`, opt(ready.line)), quick: ready.quick }
}
/** "Need help": who will call (the RM gets a task). */
export const helpAck = ({ def, name, rm }) => ({ template: TRACK_TEMPLATES.helpAck, body: `Thanks, ${name}. We have asked ${rm} to call you about ${def.title}. They will call you soon.`, quick: [] })
export const helpAgain = ({ name, rm }) => ({ template: TRACK_TEMPLATES.helpAck, body: `Thanks, ${name}. ${rm.replace(/^your/, 'Your')} already knows and will call you soon.`, quick: [] })
/** External Test: after "Done" (first), when it went unanswered (again), or when the reply was not a number (number). */
export function scoreAsk({ def, name, mode = 'first' }) {
  const body = mode === 'first' ? `Great, ${name}! What was your score in ${def.title}? Reply with the number, for example 78.`
    : mode === 'again' ? `Hi ${name}, what was your score in ${def.title}? Reply with just the number, for example 78.`
      : mode === 'range' ? `Hi ${name}, a score is out of 100. What was your score in ${def.title}? Reply with just the number, for example 78.`
        : `Thanks, ${name}. Please reply with just your score in ${def.title}, for example 78.`
  return { template: TRACK_TEMPLATES.scoreAsk, body, quick: [] }
}
/** A typed "Done" on our own test: nothing to send, the score comes by itself. */
export const autoScoreNote = ({ def, name, link }) => ({ template: TRACK_TEMPLATES.autoScore, body: `Thanks, ${name}! There is no need to reply for ${def.title}: your result reaches us as soon as you finish the test.${link ? `\nTake the test here: ${link}` : ''}`, quick: [] })
/** The result of a test: passed, or the score with what happens next. */
export function resultMessage({ def, name, score, best, pass, left, link }) {
  if (pass) return { template: TRACK_TEMPLATES.result, body: `Well done, ${name}! You passed ${def.title} with ${best}%.`, quick: [] }
  const again = left > 0 ? (def.kind === 'External Test' ? `\nYou can take it again here: ${link}\nThen send us the new score.` : `\nYou can take it again here: ${link}`) : def.ifNotPassed === 'Continue' ? '\nYour next step follows.' : '\nYour RM will be in touch.'
  return { template: TRACK_TEMPLATES.result, body: `Hi ${name}, you scored ${score}% in ${def.title}. The pass mark is ${def.passScore}%.${again}`, quick: [] }
}
/** A button tapped while the next step is not out yet: when it comes, the day only. */
export const nextOnMessage = ({ name, title, day }) => ({ template: TRACK_TEMPLATES.nextOn, body: `Thank you, ${name}! Your next step, ${title}, comes ${day}.`, quick: [] })
export function completedMessage({ track, name }) {
  const own = String(track.completionMessage || '').trim()
  const body = own ? `Hi ${name}, ${lower(own)}` : `Congratulations, ${name}! You have completed ${track.title}.${track.completionMarker ? ` ${track.completionMarker}.` : ''}`
  return { template: TRACK_TEMPLATES.completed, body, quick: [] }
}
export const stoppedMessage = ({ track, name }) => ({ template: TRACK_TEMPLATES.stopped, body: `Hi ${name}, your learning track ${track.title} has been stopped. Your RM will tell you more.`, quick: [] })

/** Every message a step can send, in order, for the editor's preview (sample name and links). */
export function stepStory({ track, def, i, n, name = 'Priya', rm = 'your RM, Sanjay Pillai,', link, session, doc, st, prevDone = null }) {
  const c = stepCfg(def, st); const out = []
  const sendWhen = i === 0 ? (Number(def.delayDays) ? `${def.delayDays} days after enrolment` : 'at enrolment') : `${Number(def.delayDays) ? `${def.delayDays} days after step ${i} is done` : `as soon as step ${i} is done`}${prevDone === REPLY_YES ? ` (at once when the person taps "${REPLY_YES}")` : ''}`
  out.push({ key: 'step', label: 'The step', when: `${sendWhen}, between 9 AM and 8 PM`, ...stepMessage({ track, def, i, n, name, link, session, doc, st, rm }) })
  if (c.info.source === 'rm') return out // 1-1 Session: one message; the RM does the rest
  if (c.remOn) {
    const cond = OWN_TESTS.includes(def.kind) ? 'if the test is not taken yet' : def.kind === '1-Many Session' ? 'if the person has not attended yet' : 'if no button is tapped'
    out.push({ key: 'reminder', label: 'Reminder', when: `${c.remDays} days after the step, ${cond}${c.max > 1 ? `; again every ${c.repeatDays} days, ${c.max} reminders in all` : ''}; then the RM gets a task to call`, ...reminderMessage({ def, name, link, session, st }) })
  } else out.push({ key: 'reminder', label: 'Reminder', when: 'none: the step waits until the person replies', none: true })
  if (c.done === REPLY_DONE) out.push({ key: 'score', label: `After "${REPLY_DONE}"`, when: 'at once; the number they reply is the score', ...scoreAsk({ def, name }) })
  if (c.done === REPLY_DONE || OWN_TESTS.includes(def.kind)) {
    out.push({ key: 'pass', label: 'Passed', when: 'at once', ...resultMessage({ def, name, best: Math.max(Number(def.passScore) || 0, 80), pass: true }) })
    out.push({ key: 'fail', label: 'Not passed', when: 'at once', ...resultMessage({ def, name, score: Math.max(0, (Number(def.passScore) || 60) - 15), pass: false, left: 1, link }) })
  }
  if (c.quick.includes(REPLY_MORE)) out.push({ key: 'more', label: `After "${REPLY_MORE}"`, when: `at once; the reminder follows ${c.moreDays} days later`, ...moreTimeAck({ def, name, link }) })
  if (c.quick.includes(REPLY_HELP)) out.push({ key: 'help', label: `After "${REPLY_HELP}"`, when: 'at once; the RM gets a task to call, due the next working day', ...helpAck({ def, name, rm }) })
  return out
}
