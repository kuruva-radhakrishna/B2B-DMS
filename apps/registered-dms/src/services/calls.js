// Calling and messaging - Investor DMS. Source: DMS_04 (CALL-001..014, MSG-001..013). Investors only.
// The phone system (Asterisk/AMI) and WhatsApp/email gateways are simulated.
import { useDb } from '@/stores/db'
import { LIMITS, WINDOW_OUTCOMES, EVENT_REQUIRED_OUTCOMES, WA_TEMPLATES, EMAIL_TEMPLATES } from '@/data/masters'
import { now } from '@/utils/format'
import { RuleError, clientName, fullName } from './lifecycle'
import { hasSwitch, isAdmin, approvalChain, isLndRole, role, canActOn } from './access'
import { notify } from './notify'

const db = () => useDb()

/** Phone Numbers list: every person and number, tagged PRIMARY or relationship (CALL-001, Fig 5635). */
export function phoneBook(c) {
  return c.members.map((m) => ({ name: fullName(m), tag: m.relationship === 'Primary' ? 'PRIMARY' : (m.relationship || 'Other').toUpperCase(), numbers: m.contacts.filter((x) => x.mobile && !x.pendingAdd).map((x) => x.mobile), key: m.key }))
}

/**
 * One call at a time per client or group (D04 §2.4). `live`: a call from the live bulk meet board
 * ({ meetId, inviteId, topic }), saved without the call log pop-up when it ends (endCall).
 */
/** X04: L&D call only meet-queue items assigned to them. Nothing assigns queue items to L&D yet, so no record call is theirs. */
const assertMayCall = () => { if (isLndRole(role())) throw new RuleError('L&D users can only call meet queue items assigned to them.') }
const lockExpired = (c) => now() - (c.callLockAt || 0) >= LIMITS.CALL_LOCK_MINUTES * 60000
/** CALL-009: a lock never outlives 30 minutes (jobs.js). */
export function releaseStaleLocks() { for (const c of db().clients) if (c.callLockBy && lockExpired(c)) c.callLockBy = null }
// CALL-004: the running call and the unsaved call log are also kept on the server, per person, so a reload cannot drop them
function keepCallState() {
  const s = db()
  ;(s.callState ||= {})[s.sessionUserId] = { call: s.activeCall ? { ...s.activeCall } : null, log: s.pendingLog ? { ...s.pendingLog, _minimised: false } : null }
}
/** Brings them back after a reload or sign-in (jobs.js); drops a copy another tab has already finished. */
export function syncCallState() {
  const s = db(); const me = s.sessionUserId
  if (s.pendingLog && s.pendingLog.madeBy !== me) s.pendingLog = null
  const kept = s.callState?.[me]; if (!kept) return
  if (s.activeCall?.key && kept.call?.key !== s.activeCall.key) s.activeCall = null
  if (s.pendingLog?.key && kept.log?.key !== s.pendingLog.key) s.pendingLog = null
  if (!s.activeCall && kept.call) s.activeCall = { ...kept.call }
  if (!s.pendingLog && kept.log) s.pendingLog = { ...kept.log }
}
/** Only a manually logged call can be abandoned. */
export function cancelPendingLog() { if (db().pendingLog?.manual) { db().pendingLog = null; keepCallState() } }
export function startCall(c, mobile, personName, { live = null } = {}) {
  assertMayCall()
  syncCallState()
  if (db().activeCall) throw new RuleError('You are already on a call.')
  if (c.stage !== 'Investor') throw new RuleError('Only Registered BAs can be called.')
  if (db().pendingLog) throw new RuleError('Please complete your incomplete call log first.')
  if (!canActOn(c)) throw new RuleError('Only the RM of this record, the people above them and Admin can call it.')
  if (c.callLockBy && c.callLockBy !== db().sessionUserId && !lockExpired(c)) throw new RuleError('Someone else is already on a call with this client or group.')
  c.callLockBy = db().sessionUserId; c.callLockAt = now()
  db().activeCall = { key: `${db().sessionUserId}:${now()}`, clientId: c.id, mobile, personName: personName || clientName(c), startedAt: now(), minimized: false, direction: 'Outbound', ...(live ? { live } : {}) }
  keepCallState()
}

/** End the simulated call. connected=false -> auto-saved with reason, no pop-up (CALL-005). */
export function endCall({ connected, reason = 'Busy' }) {
  const call = db().activeCall; if (!call) return null
  const kept = db().callState?.[db().sessionUserId]
  if (call.key && kept && kept.call?.key !== call.key) { db().activeCall = null; return null } // already ended in another tab
  const c = db().clientById(call.clientId)
  if (c.callLockBy === db().sessionUserId) c.callLockBy = null
  db().activeCall = null
  keepCallState()
  const duration = Math.max(connected ? 1 : 0, Math.round((now() - call.startedAt) / 1000))
  const base = { clientId: c.id, stageAtCall: c.stage, direction: call.direction, mobile: call.mobile, at: call.startedAt, duration: connected ? duration : 0, madeBy: db().sessionUserId, recording: connected }
  if (call.live) return endLiveMeetCall(c, call, base, connected, reason)
  if (!connected) {
    const log = { id: db().nextId('CL'), ...base, status: 'Not Connected', subStatus: reason, clientName: call.personName, comment: '' }
    db().calls.push(log)
    afterAnyCall(c, log.at)
    db().addActivity(c.id, 'call', `made a call: Not Connected (${reason})`, { callId: log.id })
    return { log }
  }
  // Connected -> Create Call Log pop-up that cannot be dismissed (CALL-003)
  db().pendingLog = { ...base, key: call.key, status: 'Connected', personName: call.personName }
  keepCallState()
  return { pending: true }
}

/**
 * Manual "Log a Call" from the Calls tab (product owner, 06 Nov 2026 - relaxes CALL-001 "system-created only").
 * Not Connected is saved at once, with the same Pool rules as a phone-system call.
 * Connected is staged like a phone-system call and finished by saveCallLog, so the same outcome rules apply
 * (comment mandatory, event first for Followup/Interested, message window, Pool conversion).
 */
export function logManualCall(c, { direction, mobile, at, duration, connected, reason }) {
  assertMayCall()
  syncCallState()
  if (db().activeCall) throw new RuleError('You are on a call. Log it when the call ends.')
  if (c.stage === 'Junk') throw new RuleError('A record in Junk cannot be called.')
  if (!canActOn(c)) throw new RuleError('Only the RM of this record, the people above them and Admin can log a call on it.')
  if (db().pendingLog) throw new RuleError('Please complete your incomplete call log first.')
  if (!mobile) throw new RuleError('Mobile Number is mandatory.')
  if (!at || at > now()) throw new RuleError('Call date and time cannot be in the future.')
  const base = { clientId: c.id, stageAtCall: c.stage, direction, mobile, at, duration: connected ? Math.max(1, duration || 0) : 0, madeBy: db().sessionUserId, recording: false, manual: true }
  const person = c.members.find((m) => m.contacts.some((x) => x.mobile === mobile))
  if (connected) { db().pendingLog = { ...base, key: `${base.madeBy}:m${now()}`, since: now(), status: 'Connected', personName: person ? fullName(person) : '' }; keepCallState(); return { pending: true } }
  if (!reason) throw new RuleError('Reason is mandatory when the call did not connect.')
  const log = { id: db().nextId('CL'), ...base, status: 'Not Connected', subStatus: reason, clientName: person ? fullName(person) : clientName(c), comment: '' }
  db().calls.push(log)
  afterAnyCall(c, log.at)
  db().addActivity(c.id, 'call', `logged a call: Not Connected (${reason})`, { callId: log.id })
  return { log }
}

/**
 * A call made from the live bulk meet board (product owner, 14 Dec 2026): a quick "please join" call, so it is saved to
 * Call Logs at once - no call log pop-up, nothing mandatory. Connected: outcome "Live meet" and, as the comment, the reason
 * the person gave (the board's Reason; changing it there changes this log, meetings.js setLiveNote). Not connected: the
 * usual reason (Busy ...). DECISION-MEET-LIVE-02 (default, confirm): the Pool after-call rules (Inactive Pool, Junk rules,
 * the Convert Client decision) and the message window do not follow from these calls; the 90-day clock restarts as for any call.
 */
function endLiveMeetCall(c, call, base, connected, reason) {
  const inv = db().meetInvites.find((i) => i.id === call.live.inviteId)
  const note = inv?.liveNote?.text || ''
  const log = { id: db().nextId('CL'), ...base, status: connected ? 'Connected' : 'Not Connected', subStatus: connected ? LIVE_MEET_OUTCOME : reason, clientName: call.personName, comment: connected ? note : '', liveMeet: { ...call.live } }
  db().calls.push(log)
  afterAnyCall(c, log.at)
  db().addActivity(c.id, 'call', `made a call during the bulk meet "${call.live.topic}": ${connected ? 'Connected' : `Not Connected (${reason})`}`, { callId: log.id })
  return { log, live: true, connected }
}
export const LIVE_MEET_OUTCOME = 'Live meet'

function afterAnyCall(c, at) { // Last Called is the call's own time and never goes back (a manual log may be dated earlier)
  c.lastCallAt = c.lastCalled = Math.max(c.lastCallAt || 0, at); c.totalCalls = (c.totalCalls || 0) + 1 // every call restarts 90-day clock (PL-004)
}

export const needsEvent = (outcome) => EVENT_REQUIRED_OUTCOMES.includes(outcome)

/** Save the pending log. For outcomes needing an event, the event must already be created (CALL-013). */
export function saveCallLog({ outcome, clientNameSel, comment, meetId = null, meetResponse = null, meetCallbackAt = null }) {
  const p = db().pendingLog; if (!p) return
  if (!outcome) throw new RuleError('Call Outcome is mandatory.')
  if (!clientNameSel) throw new RuleError('BA Name is mandatory.')
  if (!comment?.trim()) throw new RuleError('Comment is mandatory on every connected call.') // CALL-007
  if (p.madeBy !== db().sessionUserId) throw new RuleError('This call log belongs to another user.')
  const kept = db().callState?.[p.madeBy]
  if (p.key && kept && kept.log?.key !== p.key) { db().pendingLog = null; throw new RuleError('This call log was already saved.') }
  const c = db().clientById(p.clientId)
  // a real call is always logged, even if the record moved meanwhile; only a manual log is refused
  const mayAct = c.stage !== 'Junk' && canActOn(c)
  if (p.manual && !mayAct) throw new RuleError('You can no longer log a call on this record.')
  // CALL-007 / MEET-012: the next event (a meet card counts) is created before the log saves
  if (mayAct && needsEvent(outcome) && !db().events.some((e) => e.clientId === c.id && !e.cancelled && e.createdBy === p.madeBy && e.createdAt >= (p.since || p.at))
    && !db().meetInvites?.some((i) => i.clientId === c.id && i.state !== 'cancelled' && i.invitedBy === p.madeBy && i.invitedAt >= (p.since || p.at))) throw new RuleError(`Create the follow-up event before saving a ${outcome} call.`)
  const latest = p.at >= (c.lastCallAt || 0)
  const log = { id: db().nextId('CL'), clientId: p.clientId, stageAtCall: p.stageAtCall, direction: p.direction, mobile: p.mobile, at: p.at, duration: p.duration, status: 'Connected', subStatus: outcome, clientName: clientNameSel, comment: comment.trim(), madeBy: p.madeBy, recording: p.recording !== false, ...(p.manual ? { manual: true } : {}), ...(meetId ? { aboutMeet: meetId, ...(meetResponse ? { meetResponse } : {}), ...(meetResponse && meetCallbackAt ? { meetCallbackAt } : {}) } : {}) }
  db().calls.push(log)
  db().pendingLog = null
  keepCallState()
  afterAnyCall(c, p.at)
  if (mayAct && latest) c.callStatus = outcome
  db().addActivity(c.id, 'call', `${p.manual ? 'logged' : 'made'} a call: ${outcome}`, { callId: log.id })
  // MSG-001: 12 hours from the saved log; a manually logged earlier call counts from its own time
  const until = (p.manual ? p.at : now()) + LIMITS.MSG_WINDOW_HOURS * 3600000
  if (mayAct && (WINDOW_OUTCOMES[c.stage] || []).includes(outcome) && until > now() && until > (c.msgWindowUntil || 0)) c.msgWindowUntil = until
  return { log, offerDeal: c.stage === 'Investor' && outcome === 'Interested' }
}

// ---------------- Messaging (D04 §10-§16) ----------------
export const windowOpen = (c) => !!(c.msgWindowUntil && c.msgWindowUntil > now())
/** MSG-004: WhatsApp and email each have their own 24-hour reply window. The old single field was only ever set by WhatsApp replies. */
export const replyOpen = (c, channel = 'wa') => (channel === 'email' ? c.replyWindowUntilEmail || 0 : Math.max(c.replyWindowUntilWa || 0, c.replyWindowUntil || 0)) > now()
export function waNumbers(c) {
  return c.members.flatMap((m) => m.contacts.filter((x) => x.is_whatsapp && !x.pendingAdd).map((x) => ({ name: fullName(m), mobile: x.mobile, contactId: x.id })))
}
export function messagingBlockReason(c, channel, kind, opts = {}) {
  if (c.stage !== 'Investor') return 'Only Registered BAs can be messaged.'
  const sw = `${channel === 'wa' ? 'wa' : 'email'}_${opts.meetingLink ? 'template' : kind}` // kind: template | custom | document (WhatsApp only); a meeting link needs the template permission (V3 §7)
  // Who may message (product owner, 21 Nov 2026): Admin always; otherwise only the advisor of the record and the
  // people above them in the Money Honey hierarchy (their TL, that TL's VP, the VP's President) - not other TLs or
  // VPs. The windows below (12-hour template, 24-hour free text) apply to everyone, Admin included.
  if (!isAdmin()) {
    const me = db().sessionUserId
    if (!c.assignedTo || (me !== c.assignedTo && !approvalChain(c.assignedTo).includes(me))) return 'Only the RM of this record and the people above them can message this client.'
    if (!hasSwitch(sw)) return 'You do not have this permission. Ask Admin to enable it in User Access.'
  }
  // DECISION-MEET-21 (default, confirm; compliance): the link of an upcoming 1-1 meeting, to that meeting's own client, is not
  // held back by the 12-hour-after-call window. WhatsApp free text still needs the client's message in the last 24 hours (Meta).
  if (opts.meetingLink) return channel === 'wa' && kind === 'custom' && !replyOpen(c, 'wa') ? 'Free text is allowed only within 24 hours of the client\'s reply.' : null
  if (kind === 'template' && !windowOpen(c)) return 'Messaging opens for 12 hours after a Followup or Bulk meet call.'
  if ((kind === 'custom' || kind === 'document') && !replyOpen(c, channel)) return 'Free text is allowed only within 24 hours of the client\'s reply.'
  return null
}
// MSG-003: a template goes out with its own text; only the {variables} may differ
const plain = (t) => String(t || '').replace(/<blockquote[\s\S]*<\/blockquote>/gi, '').replace(/<\/?[a-z][^>]*>/gi, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[\s\u200B\uFEFF]+/g, '')
function assertTemplateText(tpl, ...texts) {
  if (!tpl) throw new RuleError('Choose an approved template.')
  const re = new RegExp(`^${plain(tpl.body).split(/\{\w+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*?')}$`)
  if (texts.some((t) => t && !re.test(plain(t)))) throw new RuleError('A template is sent with its own text. It cannot be changed.')
}
// `doc`: a document from the Document Repository or the computer, sent with the message (as in Prospect DMS). It has
// its own permission (wa_document, on for advisors); a message typed with it still needs wa_custom.
export function sendWhatsApp(c, mobile, { template, body, doc, meta = null }, kind = 'template', opts = {}) {
  if (doc) kind = 'document'
  const reason = messagingBlockReason(c, 'wa', kind, opts) || (doc && body ? messagingBlockReason(c, 'wa', 'custom', opts) : null); if (reason) throw new RuleError(reason)
  if (!waNumbers(c).some((x) => x.mobile === mobile)) throw new RuleError('WhatsApp goes only to a number on this record that is ticked as WhatsApp.') // MSG-006
  // a bulk meet message (meta.meetInviteId) is written by the meet service from the meet's own wording
  if (kind === 'template' && !meta?.meetInviteId) assertTemplateText(WA_TEMPLATES.find((t) => t.name === template), body)
  // Simulated gateway: numbers ending in 0 are "not on WhatsApp" (D04 §13.6)
  const notOnWa = String(mobile).endsWith('0')
  const msg = { id: db().nextId('WA'), clientId: c.id, stage: c.stage, mobile, at: now(), direction: 'Sent', type: kind === 'document' ? 'Document' : kind === 'template' ? 'Template' : 'Free Text', template: template || null, body: body || '', doc: doc ? { docId: doc.docId, name: doc.name, mime: doc.mime || null, size: doc.size || null, ...(doc.local ? { local: true } : {}) } : null, status: notOnWa ? 'Not on WhatsApp' : 'Sent', sentBy: db().sessionUserId, ...(meta || {}) }
  db().wa.push(msg)
  db().addActivity(c.id, 'whatsapp', doc ? `sent a document on WhatsApp: ${doc.name}` : `sent a WhatsApp ${kind === 'template' ? 'template' : 'message'}`)
  if (notOnWa) {
    for (const m of c.members) for (const x of m.contacts) if (x.mobile === mobile) x.is_whatsapp = false
    throw new RuleError('This number is not registered on WhatsApp. Please make sure and try with another number.')
  }
  setTimeout(() => { msg.status = 'Delivered' }, 1500)
  return msg
}
/** Simulate a client reply: opens the 24-hour custom window (MSG-007). */
export function simulateReply(c, channel, mobileOrEmail) {
  const entry = { id: db().nextId(channel === 'wa' ? 'WA' : 'EM'), clientId: c.id, stage: c.stage, at: now(), direction: 'Received', type: channel === 'wa' ? 'Free Text' : 'Custom', template: null, status: 'Received', sentBy: c.assignedTo }
  if (channel === 'wa') db().wa.push({ ...entry, mobile: mobileOrEmail, body: 'Thank you. Please share more details.' })
  else db().emails.push({ ...entry, email: mobileOrEmail, subject: 'Re: Follow-up on our call', body: 'Thanks, please share the details.' })
  c[channel === 'wa' ? 'replyWindowUntilWa' : 'replyWindowUntilEmail'] = now() + LIMITS.CUSTOM_REPLY_HOURS * 3600000
}
/** Money Honey address of a staff member (demo: first.last@moneyhoney.co.in). */
export const staffEmail = (u) => (u ? `${u.name.trim().toLowerCase().replace(/[^a-z]+/g, '.')}@moneyhoney.co.in` : '')
/** Addresses an email may go to - To, CC and BCC alike: only the addresses saved on the family's members. A new
 *  address is added in Data first (with approval) (product owner, 21 Nov 2026). */
export function emailRecipients(c) {
  const client = c.members.flatMap((m) => m.emails.filter((e) => !e.pendingAdd && e.email).map((e) => ({ email: e.email, name: fullName(m) })))
  return { client, staff: [] }
}
/**
 * Send an email (Frappe CRM composer, 21 Nov 2026): to one or more of the client's saved addresses, with optional CC /
 * BCC (also only addresses saved on the record), a rich-text body (`html`), documents, and the email it replies to.
 * `kind`: 'template' (needs the 12-hour window) or 'custom' (free text: needs a client reply in the last 24 hours).
 */
export function sendEmail(c, to, { template, subject, body, html = '', docs = [], cc = [], bcc = [], replyTo = null, meta = null }, kind = 'template', opts = {}) {
  const reason = messagingBlockReason(c, 'email', kind, opts); if (reason) throw new RuleError(reason)
  const tos = [].concat(to).filter(Boolean)
  const mine = emailRecipients(c).client.map((x) => x.email)
  if (!tos.length) throw new RuleError('Add at least one address in To.')
  if (tos.some((x) => !mine.includes(x))) throw new RuleError('You can only email an address saved on this record.')
  if ([...cc, ...bcc].some((x) => !mine.includes(x))) throw new RuleError('CC and BCC can only be addresses saved on this record.')
  if (kind === 'template' && !meta?.meetInviteId) assertTemplateText(db().emailTemplates.find((t) => t.name === template && t.enabled !== false) || EMAIL_TEMPLATES.find((t) => t.name === template && t.meeting), body, html)
  const msg = { id: db().nextId('EM'), clientId: c.id, stage: c.stage, email: tos[0], to: tos, cc, bcc, from: staffEmail(db().me), at: now(), direction: 'Sent', type: kind === 'template' ? 'Template' : 'Custom', template: template || null, subject, body, html, replyTo,
    docs: docs.map((d) => ({ docId: d.docId, name: d.name, mime: d.mime || null, size: d.size || null, ...(d.local ? { local: true } : {}) })), status: 'Sent', sentBy: db().sessionUserId, ...(meta || {}) }
  db().emails.push(msg)
  db().addActivity(c.id, 'email', `sent an email: ${subject}${docs.length ? ` (${docs.length === 1 ? `attached ${docs[0].name}` : `${docs.length} documents attached`})` : ''}`)
  setTimeout(() => { msg.status = 'Delivered' }, 1500)
  return msg
}

/**
 * Automatic bulk meet messages (docs/MEETINGS_V3_REPORT.md/B): sent from the company WhatsApp number and email and logged
 * in the client's WhatsApp / Email tab as "Sent automatically · Bulk meet". They are system messages with Meta-approved
 * templates, so the IS's 12-hour-after-call template window does not apply (DECISION-MEET-10 (default, confirm): compliance
 * to confirm). They still never go to a Pool or Registered record, nor to a person with "Doesn't want meet invitations".
 * Never throws: returns { msg } | { failed, msg } | { skipped: reason }.
 */
export const COMPANY_SENDER = { wa: 'Money Honey (company WhatsApp)', email: 'Money Honey <meet@moneyhoney.co.in>' }
export function sendSystemMessage(c, { channel, to, template, body, subject = '', meta = null, ics = null }) {
  if (!c) return { skipped: 'No record' }
  if (c.stage === 'Pool' || c.stage === 'Registered') return { skipped: 'This record cannot be messaged' }
  const person = meta?.meetMemberKey ? (c.members || []).find((m) => m.key === meta.meetMemberKey) : null
  if (person?.noMeetInvites) return { skipped: "Doesn't want meet invitations" }
  const base = { clientId: c.id, stage: c.stage, at: now(), direction: 'Sent', type: 'Template', template: template || null, body: body || '', auto: true, sentBy: 'system', ...(meta || {}) }
  if (channel === 'wa') {
    const msg = { id: db().nextId('WA'), ...base, mobile: to, from: COMPANY_SENDER.wa, status: 'Sent' }
    db().wa.push(msg)
    db().addActivity(c.id, 'whatsapp', 'was sent a WhatsApp automatically (bulk meet)')
    if (String(to).endsWith('0')) { msg.status = 'Not on WhatsApp'; return { failed: true, msg } } // simulated gateway (D04 §13.6)
    setTimeout(() => { msg.status = 'Delivered' }, 1500)
    return { msg }
  }
  const msg = { id: db().nextId('EM'), ...base, email: to, to: [to], cc: [], bcc: [], from: COMPANY_SENDER.email, subject, html: '', replyTo: null,
    docs: ics ? [{ docId: `ics-${Date.now().toString(36)}`, name: 'invite.ics', mime: 'text/calendar', size: ics.length, local: true }] : [], status: 'Sent' }
  db().emails.push(msg)
  db().addActivity(c.id, 'email', `was sent an email automatically (bulk meet): ${subject}`)
  setTimeout(() => { msg.status = 'Delivered' }, 1500)
  return { msg }
}

/** Simulated missed inbound call (N-02) - used from the demo toolbar. */
export function simulateMissedCall(c) {
  const owner = c.assignedTo; const tl = db().userById(owner)?.reportsTo
  const mobile = c.members[0].contacts[0].mobile
  db().calls.push({ id: db().nextId('CL'), clientId: c.id, stageAtCall: c.stage, direction: 'Inbound', mobile, at: now(), duration: 0, status: 'Not Connected', subStatus: 'Ringing', clientName: clientName(c), comment: '', madeBy: owner })
  const t = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
  notify([owner, tl], 'N-02', `Missed call from ${mobile} at ${t}.`, { path: `/record/${c.id}` })
}
