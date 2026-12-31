// Onboarding checklist of a Registered BA: two items, each run by the RM or by L&D.
//   c.onboarding = { intro: { state: 'Pending' | 'Done', ranBy?: 'RM' | 'L&D', at? }, portal: { ... } }
// The RM, a TL above them and Admin can mark an item Done (whoever can act on the record); the change is logged in Activity.
import { useDb } from '@/stores/db'
import { now } from '@/utils/format'
import { clientJoinedOf } from '@mh/core-ui/meet/attendance.js'
import { isPortalTrainingMeet } from '@mh/core-ui/meet/bulk.js'
import { RuleError } from './lifecycle'
import { canActOn } from './access'
import { lnd } from './lnd'

export const ONBOARDING_ITEMS = [{ key: 'intro', label: '1-1 Intro' }, { key: 'portal', label: 'Portal Training' }]
export const RAN_BY = ['RM', 'L&D']

/** The state of one checklist item (Pending when nothing is recorded yet). */
export const itemOf = (c, key) => c.onboarding?.[key] || { state: 'Pending' }
export const doneCount = (c) => ONBOARDING_ITEMS.filter((i) => itemOf(c, i.key).state === 'Done').length

export function markOnboardingDone(c, key, ranBy) {
  const item = ONBOARDING_ITEMS.find((i) => i.key === key)
  if (!item) throw new RuleError('Unknown checklist item.')
  if (!RAN_BY.includes(ranBy)) throw new RuleError('Choose who ran it: RM or L&D.')
  if (!canActOn(c) && !lnd.canRunOnboarding(c)) throw new RuleError('You cannot mark the checklist on this record.')
  if (itemOf(c, key).state === 'Done') return
  c.onboarding = { ...(c.onboarding || {}), [key]: { state: 'Done', ranBy, at: now() } }
  useDb().addActivity(c.id, 'onboarding', `marked ${item.label} as Done (run by ${ranBy})`)
}

// ---------------- Who can be booked for a 1-1 Intro ----------------
// product owner 28 Dec 2026: the 1-1 Intro is 1-1 only, done at the start of registering: booked only for a New BA, once.
export const INTRO_RULE_TEXT = 'A 1-1 Intro is only for a New BA whose intro is not done yet, and only one at a time.'
/** Another 1-1 Intro of this BA that is still to come (or running), or already took place. */
export const otherIntroOf = (clientId, eventId = null) => useDb().events.some((e) => e.clientId === clientId && e.id !== eventId && !e.cancelled &&
  (e.type === '1-1 Intro' || e.tag === '1-1 Intro') && (e.end > now() || clientJoinedOf(e) !== false))
/** Why a 1-1 Intro can't be booked for this record ('' = it can). eventId: the event being changed into one. */
export function introBlock(c, eventId = null) {
  const ok = !!c && c.stage === 'Investor' && c.invStatus === 'Prospect' && itemOf(c, 'intro').state !== 'Done' && !otherIntroOf(c.id, eventId)
  return ok ? '' : INTRO_RULE_TEXT
}

// ---------------- Completion from meetings (BA-011, EVT-003, MEET-015) ----------------
const TYPE_ITEM = { '1-1 Intro': 'intro', 'Portal Training': 'portal' }
// who ran it: L&D when they were in it, otherwise the most senior colleague in it (30 Dec 2026: intros and trainings are run by seniors)
const ranByOf = (e) => { const us = (e.attendees || [e.createdBy]).map((id) => useDb().userById(id)).filter(Boolean); if (us.some((u) => ['LND', 'LNDL'].includes(u.role))) return 'L&D'; return ['President', 'VP', 'TL'].find((r) => us.some((u) => u.role === r)) || 'RM' }
function completeFromMeeting(clientId, key, ranBy, at) {
  const db = useDb(); const c = db.clientById(clientId)
  if (!c || !['Investor', 'Unassigned'].includes(c.stage) || itemOf(c, key).state === 'Done') return
  c.onboarding = { ...(c.onboarding || {}), [key]: { state: 'Done', ranBy, at } }
  db.addActivity(c.id, 'onboarding', `${ONBOARDING_ITEMS.find((i) => i.key === key).label} marked Done from the meeting (run by ${ranBy})`, { actor: null })
}
/** Marks the items whose meeting took place. Safe to run again. Informational: status and clocks are not touched. */
export function syncOnboarding() {
  const db = useDb()
  // EVT-003: a 1-1 Intro / Portal Training event (by its type, product owner 28 Dec 2026; an older In-Person one by its tag). Online or in person: once it is over it is Done, unless Google Meet or the RM says the client didn't join (31 Dec 2026).
  for (const e of db.events) {
    const key = TYPE_ITEM[e.type] || TYPE_ITEM[e.tag]
    if (!key || e.cancelled || !e.clientId) continue
    if (e.end <= now() && clientJoinedOf(e) !== false) completeFromMeeting(e.clientId, key, ranByOf(e), e.end)
  }
  // BA-011 / MEET-015: Attended at a Portal Training 1-Many (Zoom report, or confirmed for the common link)
  const training = new Map(db.meetCache.filter(isPortalTrainingMeet).map((m) => [m.meetId, m]))
  for (const i of db.meetInvites) {
    const meet = training.get(i.meetId)
    if (meet && (i.attendance?.attended === true || i.attendance?.answer === 'yes')) completeFromMeeting(i.clientId, 'portal', 'L&D', meet.actualEnd || meet.start)
  }
}
