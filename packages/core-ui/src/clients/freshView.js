// Fresh view: which part of a record's history a user is shown. Everything stays stored; this only decides the start.
// - POOL-016 (as in B2C): after a return to the Pool, history before `freshViewAfter` is hidden from everyone but Admin.
// - Product owner, 30 Dec 2026: the RM WORKING the record (its owner, or the holder of a Pool batch) sees it only from the
//   start of the current working period, so earlier conversations that went nowhere do not colour the next call.
//   A period starts when the record is returned to the Pool, comes back to the Active Pool, or gets a new owner
//   (Admin assigns, IS / RM Mapping transfer, handover, Inactive BA Queue). Admin, and supervisors looking at someone
//   else's record, keep the wider view (coaching needs the whole story).
// "Carried in from the previous system: n earlier calls" is a note about the old system, not a new owner: not a start.
const POOL_START = /^(Returned to the Pool|Back in the Active Pool:)/
const NOT_A_START = /^Carried in from/
// takeoverDate is stamped at the end of the save that converts / takes the record, a few ms AFTER the items that same
// save writes (the event or call logged while converting). Those belong to the new owner, so a takeover counts from
// one minute earlier. Pool returns stay exact: the last call that sent the record back is what must not be seen.
const TAKEOVER_GRACE = 60 * 1000
// A call is stamped when it STARTS; the conversion is saved after it ends and the form is filled. So when the new owner
// made the call that led to the takeover (their latest call in the 30 minutes before it), the period starts with that call.
const CALL_WINDOW = 30 * 60 * 1000

function takeoverStart(client, calls) {
  const t = client.takeoverDate
  if (!t) return 0
  let start = t - TAKEOVER_GRACE
  for (const c of calls || []) {
    if (c.clientId === client.id && c.madeBy === client.assignedTo && c.at <= t && c.at >= t - CALL_WINDOW && c.at < start) start = c.at
  }
  return start
}

/** The time the current working period began (0 = no limit). `calls` lets the converting call count as the owner's. */
export function workingPeriodStart(client, activities, calls) {
  if (!client) return 0
  let t = Math.max(client.freshViewAfter || 0, takeoverStart(client, calls))
  for (const a of activities || []) {
    if (a.clientId !== client.id || !(a.at > t)) continue
    if (a.type === 'owner' && !NOT_A_START.test(a.text || '')) t = Math.max(t, a.at - TAKEOVER_GRACE)
    else if (a.type === 'stage' && POOL_START.test(a.text || '')) t = a.at
  }
  return Math.max(0, t)
}

/**
 * The `since` every record tab filters on.
 * @param me          the signed-in user ({ id, role })
 * @param supervisor  true for TL / VP / President (Admin is handled here)
 */
export function historySince({ client, activities, calls, me, supervisor }) {
  if (!client || !me || me.role === 'Admin') return 0
  const working = client.assignedTo === me.id || client.batchOf === me.id || (!client.assignedTo && !supervisor)
  if (working) return workingPeriodStart(client, activities, calls)
  return supervisor ? client.freshViewAfter || 0 : workingPeriodStart(client, activities, calls)
}

/** The line shown at the foot of the Activity tab when part of the history is hidden. */
export const HIDDEN_HISTORY_NOTE = 'Earlier history is kept but not shown: you see this record from when it came to you, so past conversations do not colour the next one.'
