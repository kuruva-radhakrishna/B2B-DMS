// Ownership and stage timeline of a record (Admin only; pure rules shared by both websites; code only, no data).
// Built from what the website really holds: the stage / owner entries in Activity, the record's ownershipHistory and the
// Junk log. Nothing is made up: a period with no recorded owner says so.

const DAY = 86400000
const SAME_MOMENT = 5000 // one action writes its activity and its ownership row at (almost) the same time

const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`
const REGISTERED = 'Registered BA'
const QUEUE = 'Inactive BA Queue'
const INACTIVE = 'Inactive Pool'

/** What one stage / owner activity says happened, or null when it moves neither the owner nor the stage. */
function readEntry(a, findUser) {
  const t = a.text || ''; let m
  const by = (name) => findUser({ name: name.trim() })?.id || null
  if ((m = t.match(/^(?:Added to the Pool \((.*) import\)|imported it into the Pool \((.*)\))/))) return { stage: 'Pool', owner: null, reason: `Imported to the Pool (${m[1] || m[2]})` }
  if ((m = t.match(/^moved it from Pool to (Prospect|Lead)/))) return { stage: m[1], owner: a.actor, reason: `Converted from Pool to ${m[1]}` }
  if ((m = t.match(/^moved it from (Prospect|Lead) to (Lead|Prospect)/))) return { stage: m[2], reason: `Moved from ${m[1]} to ${m[2]}` }
  if ((m = t.match(/^Admin converted to (Prospect|Lead) for (.+)$/))) return { stage: m[1], owner: by(m[2]), reason: `Assigned by Admin as ${m[1]}` }
  if ((m = t.match(/^(Release to Pool|Admin release) from (\w+)/))) return { stage: 'Pool', owner: null, release: true, reason: `${m[1] === 'Admin release' ? 'Released by Admin' : 'Released to Pool'} from ${m[2]}` }
  // each Pool call that leaves the record in the Pool, and the end of its 30 days (product owner, 28 Dec 2026)
  // (poolCycle: on the Prospect site these are rebuilt from the call logs, below; the activity line is used only when no call
  // log stands behind it, e.g. a call carried in from the previous system)
  if ((m = t.match(/^Call not connected \((.*?)\): moved to the Inactive Pool for (\d+) days/))) return { stage: INACTIVE, owner: null, force: true, poolCycle: true, reason: `Pool call not connected (${m[1]}): Inactive Pool for ${m[2]} days` }
  if ((m = t.match(/^Kept in the Pool after the call(?: \((.*?)\))?: moved to the Inactive Pool for (\d+) days/))) return { stage: INACTIVE, owner: null, force: true, poolCycle: true, reason: `Pool call${m[1] ? ` (${m[1]})` : ''}, not taken: Inactive Pool for ${m[2]} days` }
  if ((m = t.match(/^Released to Pool \(Inactive for (\d+) days\)/))) return { stage: INACTIVE, owner: null, force: true, poolCycle: true, reason: `Pool call, not taken: Inactive Pool for ${m[1]} days` } // older wording
  if (/^Back in the Active Pool/.test(t)) return { stage: 'Pool', owner: null, poolCycle: true, reason: t }
  if (/^Returned to the Pool/.test(t)) return null // the neutral line the next RM sees; the release itself is above it
  if (/^Taken out of the Pool/.test(t)) return { stage: 'Pool', owner: null, force: true, reason: t }
  if ((m = t.match(/^(.+) from (Prospect|Lead)$/))) return { stage: 'Pool', owner: null, reason: `${m[1]} from ${m[2]}` }
  if ((m = t.match(/^Moved to Junk by the system \((\w+): (.*)\)$/))) return { stage: 'Junk', owner: null, junk: true, reason: `Moved to Junk by the system: rule ${m[1]} (${m[2]})` }
  if (/^Moved to Junk by Admin/.test(t)) return { stage: 'Junk', owner: null, junk: true, reason: t }
  if (/^Restored from Junk/.test(t)) return { stage: /Pool/.test(t) ? 'Pool' : QUEUE, owner: null, reason: t }
  if (/registered (the record )?as a BA|^Registered: confirmed/.test(t)) return { stage: REGISTERED, force: true, reason: 'Registered as a BA: handed over to Registered B2B' }
  if ((m = t.match(/^Admin reverted the conversion\. Record returned to (\w+)/))) return { stage: m[1], force: true, reason: 'Registration reverted by Admin' }
  if ((m = t.match(/^Prospect created/))) return { stage: 'Prospect', reason: 'Created manually (approved)' }
  if (/^Created from group removal/.test(t)) return { force: true, reason: t }
  // Registered B2B
  if ((m = t.match(/^Received from Prospect B2B .*?(?:Registered|Converted) by (.+?) \((MHF\d+)\)/))) return { stage: REGISTERED, reason: `Handed over from Prospect B2B (registered by ${m[1]}, ${m[2]})` }
  if (/^(Moved to Unassigned Investors|Moved to Inactive BA Queue)/.test(t)) return { stage: QUEUE, owner: null, reason: 'Moved to the Inactive BA Queue: no transaction in time (system)' }
  if ((m = t.match(/^Assigned from Inactive BA Queue to (.+?) \((\w+)\)/))) return { stage: REGISTERED, owner: by(m[1]), reason: 'Assigned from the Inactive BA Queue', code: m[2] }
  if ((m = t.match(/^Returned from the Inactive BA Queue to (.+?):/))) return { stage: REGISTERED, owner: by(m[1]), reason: 'Returned from the queue: a transaction was reported late' }
  if ((m = t.match(/^Back to (.+?)'s Registered BAs/))) return { stage: REGISTERED, owner: by(m[1]), reason: t }
  if ((m = t.match(/^Book Code (\w+) transferred via (?:RM|IS) Mapping to (.+)$/))) return { owner: by(m[2]), reason: 'Transferred via RM Mapping', code: m[1] }
  if ((m = t.match(/^Transferred via (?:IS|RM) Mapping to (.+)$/))) return { owner: by(m[1]), reason: 'Transferred via RM Mapping' }
  if ((m = t.match(/^(?:Book Code \w+ handed|Handed) over from (.+?) to (.+?) \(/))) return { owner: by(m[2]), reason: `Handed over from ${m[1]} (user handover)` }
  if ((m = t.match(/^Admin assigned to (.+)$/))) return { owner: by(m[1]), reason: 'Assigned by Admin' }
  return null // calls carried in, investments, data checks: no change of owner or stage
}

const stageNow = (c) => (c.stage === 'Investor' || c.stage === 'Registered' ? REGISTERED : c.stage === 'Unassigned' ? QUEUE : c.stage === 'Pool' && c.poolState === 'Inactive' ? INACTIVE : c.stage)

/**
 * @param {{ client, activities: object[], junkLog: object[], users: object[], prospectSite: boolean, now?: number }} o
 * @returns {{ entries: object[] (newest first), source: string, importedAt: number|null, stages: string[], releases: number }}
 */
export function ownershipTimeline({ client, activities, junkLog = [], users, prospectSite, calls = null, inactiveDays = 30, now = Date.now() }) {
  const findUser = ({ id, name }) => users.find((u) => (id ? u.id === id : u.name === name))
  let releases = 0
  const points = []
  const acts = activities.filter((a) => a.clientId === client.id && (a.type === 'stage' || a.type === 'owner')).sort((a, b) => a.at - b.at)
  for (const a of acts) {
    const p = readEntry(a, findUser); if (!p) continue
    if (p.release) p.reason += ` (${ordinal(++releases)} release)`
    if (p.junk) {
      const log = junkLog.find((e) => e.clientId === client.id && e.action === 'Moved to Junk' && Math.abs(e.at - a.at) < SAME_MOMENT)
      if (log?.comment && !p.reason.includes(log.comment) && !/^Junk rule/.test(log.comment)) p.reason += `: ${log.comment}`
    }
    points.push({ ...p, at: a.at, actor: a.actor })
  }
  // Pool calls, from the call logs (product owner, 28 Dec 2026: the History must agree with the Calls tab). A Pool call that
  // did not take the record out of the Pool (no conversion or Junk right after it) sent it to the Inactive Pool for 30 days
  // (POOL-005, POOL-018); after that it was back in the Active Pool, waiting for the next batch.
  if (prospectSite && calls) {
    const CALL_LINK = 2 * 3600000 // a conversion or Junk move written within 2 hours of the call came from that call
    const cycle = []
    const pc = calls.filter((x) => x.clientId === client.id && x.stageAtCall === 'Pool' && !x.liveMeet).sort((a, b) => a.at - b.at)
    for (const x of pc) {
      const end = x.at + (x.duration || 0) * 1000
      if (points.some((p) => !p.poolCycle && p.stage && p.stage !== 'Pool' && p.stage !== INACTIVE && p.at >= x.at && p.at - end < CALL_LINK)) continue
      const connected = x.status === 'Connected' && (x.duration || 0) > 0
      cycle.push({ at: end, actor: x.madeBy, stage: INACTIVE, owner: null, force: true, fromCall: true,
        reason: connected ? `Pool call (${x.subStatus || 'connected'}), not taken: Inactive Pool for ${inactiveDays} days` : `Pool call not connected (${x.subStatus || 'no answer'}): Inactive Pool for ${inactiveDays} days` })
      cycle.push({ at: end + inactiveDays * DAY, actor: null, stage: 'Pool', owner: null, fromCall: true, reason: `Back in the Active Pool: ${inactiveDays} days in the Inactive Pool are over` })
    }
    // the activity lines that say the same thing give way to the call logs (one entry per move)
    for (let i = points.length - 1; i >= 0; i--) if (points[i].poolCycle && cycle.some((q) => q.stage === points[i].stage && Math.abs(q.at - points[i].at) < DAY)) points.splice(i, 1)
    // a "back in the Active Pool" that lands after the record had already moved on did not happen
    const stops = [...points, ...cycle].filter((p) => !(p.fromCall && p.stage === 'Pool')).map((p) => p.at).sort((a, b) => a - b)
    for (const q of cycle) if (!(q.stage === 'Pool' && (q.at > now || stops.some((t) => t > q.at - inactiveDays * DAY && t < q.at)))) points.push(q)
  }
  // Junk moves and restores that only the Junk log knows about
  for (const e of junkLog) {
    if (e.clientId !== client.id || points.some((p) => Math.abs(p.at - e.at) < 60000)) continue
    if (e.action === 'Moved to Junk') points.push({ at: e.at, stage: 'Junk', owner: null, reason: `Moved to Junk by ${e.by}${e.comment ? `: ${e.comment}` : ''}` })
    else points.push({ at: e.at, stage: /Queue/.test(e.action) ? QUEUE : 'Pool', owner: null, reason: e.action })
  }
  // the record's own ownership rows: who held it from when to when
  const rows = (client.ownershipHistory || []).filter((h) => h.from).sort((a, b) => a.from - b.from)
  rows.forEach((h, i) => {
    const at = points.find((p) => Math.abs(p.at - h.from) < SAME_MOMENT)
    if (at) { if (at.owner !== null) { at.owner = h.userId; at.code = h.dataCode } }
    else points.push({ at: h.from, owner: h.userId, code: h.dataCode, reason: 'Assigned', weak: true })
    const next = rows[i + 1]
    if (h.to && !(next && Math.abs(next.from - h.to) < SAME_MOMENT) && !points.some((p) => Math.abs(p.at - h.to) < SAME_MOMENT)) points.push({ at: h.to, owner: null, reason: 'No longer held', weak: true })
  })
  points.sort((a, b) => a.at - b.at)

  const createdAt = client.importDate || client.createdAt || null
  if (createdAt && (!points.length || points[0].at - createdAt > 60000)) {
    points.unshift({ at: createdAt, stage: prospectSite ? 'Pool' : REGISTERED, owner: null, reason: `Record created${client.source ? ` (${client.source})` : ''}` })
  }

  const entries = []
  let state = { stage: prospectSite ? 'Pool' : REGISTERED, owner: null, code: null }
  for (const p of points) {
    const owner = p.owner === undefined ? state.owner : p.owner
    const next = { stage: p.stage || state.stage, owner, code: owner ? p.code || (owner === state.owner ? state.code : null) : null }
    const last = entries[entries.length - 1]
    if (last && !p.force && next.stage === state.stage && next.owner === state.owner) { if (next.code && !last.code) last.code = next.code; continue }
    // the same moment described twice (the activity and the ownership row): keep one entry
    if (last && Math.abs(p.at - last.from) < SAME_MOMENT) Object.assign(last, next, { reason: p.weak ? last.reason : p.reason, by: last.by || p.actor })
    else entries.push({ ...next, from: p.at, reason: p.reason, by: p.actor || null })
    state = next
  }

  // the record as it is today always closes the timeline
  const stage = stageNow(client)
  const holder = ['Pool', INACTIVE, 'Junk', QUEUE].includes(stage) ? null : client.assignedTo || null
  const last = entries[entries.length - 1]
  if (last && (last.stage !== stage || last.owner !== holder)) {
    const at = [client.takeoverDate, client.movedOn, client.unassignedSince].filter((t) => t && t > last.from).sort((a, b) => b - a)[0]
    if (at) entries.push({ stage, owner: holder, code: holder ? client.dataCode || null : null, from: at, reason: holder ? 'Assigned' : `Moved to ${stage}`, by: null })
    else Object.assign(last, { stage, owner: holder })
  }
  entries.forEach((e, i) => {
    e.until = entries[i + 1]?.from || null
    e.days = Math.max(0, Math.floor(((e.until || now) - e.from) / DAY))
    e.batchOf = !e.until && client.stage === 'Pool' ? client.batchOf || null : null
  })

  const stages = []
  // the stage path: Pool and its Inactive Pool periods count as one "Pool" (product owner, 28 Dec 2026)
  for (const e of entries) { const s = e.stage === INACTIVE ? 'Pool' : e.stage; if (stages[stages.length - 1] !== s) stages.push(s) }
  return {
    entries: entries.reverse(),
    source: client.originalSource ? `${client.originalSource}, via ${client.source}` : client.source || 'Not recorded',
    importedAt: createdAt,
    stages,
    releases: prospectSite ? Math.max(releases, client.counters?.releases || 0) : null, // a Registered BA never goes to the Pool
  }
}
