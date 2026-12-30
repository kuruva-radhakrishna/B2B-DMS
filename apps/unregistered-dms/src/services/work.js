// Notes, Tasks, Events. Source: DMS_05 (NOTE-*, TASK-*, EVT-*), DMS_X07 N-04..N-11.
import { useDb } from '@/stores/db'
import { LIMITS } from '@/data/masters'
import { now } from '@/utils/format'
import { notify } from './notify'
import { onLndTaskChange, lnd } from './lnd'
import { isLndRole, canActOn } from './access'
import { isOnboardingEvent } from '@mh/core-ui/meet/rules.js'
import { RuleError, convertFromPool, assertRoom } from './lifecycle'

const db = () => useDb()
/** EVT-002 (same rule on both servers): no event starts in the past, with LIMITS.PAST_EVENT_GRACE_MINUTES' grace; an all-day
 *  event may be today. Not checked: a bulk meet card (the meet's own time), a meeting started now, an In-Person meeting logged after it was held. */
const startsInPast = (ev) => ev.type !== 'Bulk Meet' && ev.type !== 'In-Person Meeting' && ev.meeting?.kind !== 'one_now' &&
  ev.start < (ev.allDay ? new Date(now()).setHours(0, 0, 0, 0) : now() - LIMITS.PAST_EVENT_GRACE_MINUTES * 60000)
const uname = (id) => db().userById(id)?.name || ''

// ---------------- Events (EVT-001..006) ----------------
export function createEvent(ev) {
  if (!ev.type) throw new RuleError('Event type is mandatory.')
  if (!ev.title?.trim()) throw new RuleError('Title is mandatory.')
  if (!ev.allDay && ev.end < ev.start) throw new RuleError('End time cannot be before start time.')
  if (startsInPast(ev)) throw new RuleError('An event cannot start in the past.')
  if (ev.type !== 'Internal Meeting' && !ev.clientId) throw new RuleError('Link the event to a Prospect or Lead.') // D05 §4.5
  const c = ev.clientId ? db().clientById(ev.clientId) : null
  // X04 ACTIONS (EVT-002): on a record L&D create only 1-1 Intro / Portal Training events for their participants; bulk meet cards are MEET-006
  if (c && isLndRole(db().me?.role) && ev.type !== 'Bulk Meet' && !(isOnboardingEvent(ev) && lnd.lndMayOpen(c))) throw new RuleError('L&D can only create 1-1 Intro or Portal Training events, for people on their tracks.')
  if (c && ev.type !== 'Bulk Meet' && !isLndRole(db().me?.role) && (c.stage === 'Junk' || !canActOn(c))) throw new RuleError('You cannot add events to this record.')
  if (c?.stage === 'Pool') assertRoom(db().sessionUserId) // D05 §4.5 - 1500 check before converting
  if (ev.type === '1-1 Intro') throw new RuleError('A 1-1 Intro is for a registered BA, on Registered B2B.') // product owner 28 Dec 2026
  const e = { id: db().nextId('EV'), createdBy: db().sessionUserId, createdAt: now(), attendees: [db().sessionUserId], clientNames: [], description: '', reminders: [...(db().settings?.eventReminders || [10])], ...ev }
  db().events.push(e)
  if (c) {
    db().addActivity(c.id, 'event', 'has created an event', { eventId: e.id })
    if (c.stage === 'Pool') convertFromPool(c, 'Prospect', db().sessionUserId) // POOL-012: event on Pool record converts to Prospect
  }
  return e
}
export function updateEvent(e, patch) {
  if (!patch.allDay && patch.end < patch.start) throw new RuleError('End time cannot be before start time.')
  if (patch.start !== undefined && patch.start !== e.start && startsInPast({ ...e, ...patch })) throw new RuleError('An event cannot start in the past.')
  if (patch.type === '1-1 Intro' && e.type !== '1-1 Intro') throw new RuleError('A 1-1 Intro is for a registered BA, on Registered B2B.') // product owner 28 Dec 2026
  Object.assign(e, patch)
}

// ---------------- Notes (NOTE-001..009) ----------------
export function createNote({ title, content, clientId = null }) {
  if (!title?.trim()) throw new RuleError('Title is mandatory.')
  if (clientId && isLndRole(db().me?.role)) throw new RuleError('L&D users can only create General notes.') // X04 ACTIONS (NOTE-002)
  if (clientId) {
    // the record's people, or the caller's own wrap-up note within an hour of the call (the record may just have gone back to the Pool)
    const c = db().clientById(clientId)
    if (!c || (!canActOn(c) && !db().calls.findLast((x) => x.clientId === clientId && x.madeBy === db().sessionUserId && now() - x.at < 3600000))) throw new RuleError('You cannot add notes to this record.')
  }
  const n ={ id: db().nextId('NT'), title: title.trim(), content, clientId, createdBy: db().sessionUserId, createdAt: now(), updatedAt: now(), updatedBy: db().sessionUserId, pinnedHome: false, pinnedClient: false }
  db().notes.push(n)
  if (clientId) db().addActivity(clientId, 'note', 'added a note', { noteId: n.id })
  return n
}
export function updateNote(n, { title, content }) {
  if (n.createdBy !== db().sessionUserId) throw new RuleError('Only the creator can edit this note.') // NOTE-003
  if (!title?.trim()) throw new RuleError('Title is mandatory.')
  Object.assign(n, { title: title.trim(), content, updatedAt: now(), updatedBy: db().sessionUserId })
}
/** Pins belong to the user ("a user can pin five notes", D05 §2.7) and to the screen: 'home' | 'client', each with its own
 *  state and limit 5 / 3 (NOTE-007, NOTE-008). Anyone who can see a note can pin it for themselves. */
const pinList = (n, where) => n.pins?.[where] || [] // old single flags are migrated on store load (db.js)
export const isPinned = (n, where) => pinList(n, where).includes(db().sessionUserId)
export function togglePin(n, where) {
  const me = db().sessionUserId
  const list = pinList(n, where)
  n.pins = n.pins || { home: [], client: [] }
  if (list.includes(me)) { n.pins[where] = list.filter((u) => u !== me); return false }
  const limit = where === 'home' ? LIMITS.PIN_HOME : LIMITS.PIN_CLIENT
  const mine = db().notes.filter((x) => (where === 'client' ? x.clientId === n.clientId : true) && isPinned(x, where))
  if (mine.length >= limit) throw new RuleError(`You can pin up to ${limit} notes ${where === 'home' ? 'on the Notes screen' : 'in this client'}. Please unpin one first.`)
  n.pins[where] = [...list, me]
  return true
}

// ---------------- Tasks (TASK-001..009) ----------------
/** Assignable users (TASK-003): IS -> team ISs + own TL + self; TL -> team + own senior + self. Others: own downline + senior + self (scope not defined). */
export function assignableUsers() {
  const me = db().me
  const team = db().users.filter((u) => u.active && (u.reportsTo === me.reportsTo || u.reportsTo === me.id) && u.id !== me.id && (me.role !== 'IS' || u.role === 'IS'))
  const senior = db().userById(me.reportsTo)
  return [me, ...team.filter((u) => u.reportsTo === me.id || me.role === 'IS'), ...(senior ? [senior] : [])]
}
/** TASK-003 / OQ-32: Admin assigns to anyone; others to the people in assignableUsers. */
function assertAssignee(id) {
  const ok = db().me?.role === 'Admin' ? db().userById(id)?.active !== false && !!db().userById(id) : assignableUsers().some((u) => u.id === id)
  if (!ok) throw new RuleError('You cannot assign a task to this person.')
}
const CLOSED_TASK = ['Completed', 'Rejected', 'Expired']
export function createTask(t) {
  for (const [k, l] of [['title', 'Title'], ['priority', 'Priority'], ['assignedTo', 'Assigned To']]) if (!t[k]) throw new RuleError(`${l} is mandatory.`)
  assertAssignee(t.assignedTo)
  const task = { id: db().nextId('TK'), remark: '', description: '', createdBy: db().sessionUserId, createdAt: now(), updatedAt: now(), ...t, status: 'To-Do' }
  db().tasks.push(task)
  if (task.assignedTo !== db().sessionUserId) notify(task.assignedTo, 'N-05', `${uname(task.createdBy)} assigned you a task: ${task.title}.${task.due ? ` Due ${new Date(task.due).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}.` : ''}`, { path: '/tasks', query: { open: task.id } })
  return task
}
export function updateTask(task, patch) {
  if (CLOSED_TASK.includes(task.status)) throw new RuleError('This task is closed and cannot be changed.') // TASK-004..006
  if (patch.status === 'Expired') throw new RuleError('Expired is set by the system.')
  const me = db().sessionUserId
  if (patch.assignedTo && patch.assignedTo !== task.assignedTo) assertAssignee(patch.assignedTo)
  const selfAssigned = task.createdBy === task.assignedTo
  const detailsChanged = ['title', 'description', 'priority', 'due', 'assignedTo'].some((k) => k in patch && patch[k] !== task[k])
  if (detailsChanged && task.createdBy !== me) throw new RuleError('Only the creator can change task details. The assignee can change the status.') // TASK-007
  if ('status' in patch && patch.status !== task.status && !selfAssigned && task.assignedTo !== me && task.createdBy !== me) throw new RuleError('Only the assignee can change the status.')
  if (['Completed', 'Rejected'].includes(patch.status) && !patch.remark?.trim()) throw new RuleError('Remark is required when completing or cancelling a task.') // TASK-006
  const oldStatus = task.status
  Object.assign(task, patch, { updatedAt: now() })
  if (patch.status && patch.status !== oldStatus && task.lnd) onLndTaskChange(task) // Learning help task: resumes or pauses the enrolment (B2B_08 §8.3)
  if (patch.status && patch.status !== oldStatus && !selfAssigned) {
    const who = uname(task.assignedTo)
    if (patch.status === 'Completed') notify(task.createdBy, 'N-07', `${who} marked ${task.title} as Completed. Remark: "${task.remark}"`, { path: '/tasks' })
    else if (patch.status === 'Rejected') notify(task.createdBy, 'N-08', `${who} marked ${task.title} as Rejected. Remark: "${task.remark}"`, { path: '/tasks' })
    else notify(task.createdBy, 'N-06', `${who} updated ${task.title} to ${patch.status}.`, { path: '/tasks' })
  }
}

// Deals live in Investor DMS only (split prompt §6.8).
