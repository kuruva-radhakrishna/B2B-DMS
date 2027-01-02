// Approval engine. Source: DMS_03 §20-§27, APP-001..APP-010, DMS_X02 APPROVAL_REQUEST, DMS_X05 OBJECT_STATUS,
// DMS_X07 N-21..N-26. Categories: Name, Mobile, Email, Delete Mobile/Email, Group Member, New Prospect.
import { useDb } from '@/stores/db'
import { now } from '@/utils/format'
import { approvalChain, canActOn, canOwnRecords, hasSwitch, isLndRole, visibleUserIds } from './access'
import { assertNoDuplicate, recentlyScreened, sameValues } from './numberCheck'
import { transact } from '@/stores/sync'
import { notify } from './notify'
import { RuleError, assertRoom, clientName, fullName, releaseToPool } from './lifecycle'
import { newFamilyId } from './family'

const db = () => useDb()
const uname = (id) => db().userById(id)?.name || ''

export function pendingFor(clientId) { return db().approvals.filter((a) => a.clientId === clientId && a.status === 'Pending') }
export function currentStep(req) { return req.chain.find((s) => s.state === 'Pending') }
export function isMyTurn(req) { return currentStep(req)?.userId === db().sessionUserId }
export function myPendingApprovals() { return db().approvals.filter((a) => a.status === 'Pending' && isMyTurn(a)) }

/** USR-009: who takes over a deactivated top approver's level: the highest active person now above the requester, else an Admin. */
function standInFor(req) {
  const usable = (id) => id !== req.requestedBy && db().userById(id)?.active !== false && !req.chain.some((s) => s.userId === id)
  return [...approvalChain(req.requestedBy)].reverse().find(usable) || db().users.find((u) => u.role === 'Admin' && usable(u.id))?.id || null
}

/** Advance to the next present approver; absent approvers are skipped (APP-007). Top approver absent -> waits. */
function activateNext(req) {
  const idx = req.chain.findIndex((s) => s.state === 'Waiting')
  if (idx === -1) return false
  for (let i = idx; i < req.chain.length; i++) {
    const s = req.chain[i]; const u = db().userById(s.userId)
    const isTop = i === req.chain.length - 1
    // USR-009: a deactivated approver is treated as absent. At the top they never come back, so the level passes on
    // (still approved by someone: nothing goes through unapproved).
    if (u?.active === false) {
      const next = isTop ? standInFor(req) : null
      if (next) req.chain.push({ userId: next, state: 'Waiting', at: null, edited: false })
      if (!isTop || next) { s.state = 'Skipped'; s.at = now(); continue }
    }
    if (u?.availability === 'Absent' && !isTop) { s.state = 'Skipped'; s.at = now(); continue }
    s.state = 'Pending'
    notifyApprover(req, s.userId)
    return true
  }
  return false
}

/** USR-009: steps already waiting on a user who has since been deactivated, or is now Absent, move on by the same rule (jobs.js). */
export function rerouteDeactivatedApprovers() {
  const stuck = () => db().approvals.filter((a) => {
    const s = a.status === 'Pending' && currentStep(a)
    if (!s) return false
    const u = db().userById(s.userId); const top = s === a.chain[a.chain.length - 1]
    return (u?.active === false && (!top || standInFor(a))) || (u?.availability === 'Absent' && !top)
  })
  if (!stuck().length) return
  return transact(() => { for (const req of stuck()) { currentStep(req).state = 'Waiting'; activateNext(req) } })
}

function notifyApprover(req, userId) {
  const c = db().clientById(req.clientId)
  const adv = uname(req.requestedBy)
  const link = { path: req.category === 'New Prospect' ? '/prospects' : `/record/${req.clientId}`, query: { tab: 'data', approval: req.id } }
  if (req.category === 'New Prospect') return notify(userId, 'N-21', `${adv} added a new Prospect entry. Review before it goes live.`, { path: '/prospects', query: { review: req.id } })
  if (req.category === 'Group Member' && req.payload?.op === 'add') return notify(userId, 'N-22', `${adv} added a new Group Member (${fullName(req.payload.member)}) under ${clientName(c)}. Review before it goes live.`, link)
  if (req.category === 'Group Member') return notify(userId, 'GM-REMOVE', `${adv} requested to remove ${req.payload.memberKeys.length} group member(s) from ${clientName(c)}'s group. Review before it goes live.`, link)
  const memberName = req.changes?.[0]?.memberName || clientName(c)
  notify(userId, 'N-23', `${adv} requested a change to ${memberName}'s record under ${clientName(c)}. Review before it goes live.`, link)
}

/** The last mobile / email of a person is never deleted (enforced here, not only on the Data tab). */
function assertKeepsContact(c, changes) {
  for (const [section, rowsKey, val, msg] of [['contact', 'contacts', 'mobile', 'At least one mobile number must remain. Change the number instead of deleting the last one.'], ['email', 'emails', 'email', 'The last email address cannot be deleted. Change it instead.']]) {
    const mine = changes.filter((x) => x.section === section)
    const gone = mine.filter((x) => x.kind === 'delete' || (x.kind === 'modify' && !x.new))
    for (const key of new Set(gone.map((x) => x.memberKey))) {
      const m = c.members.find((x) => x.key === key); if (!m) continue
      if (mine.some((x) => x.memberKey === key && x.kind === 'add' && x.new)) continue
      const ids = new Set(gone.filter((x) => x.memberKey === key).map((x) => x.rowId))
      if (!(m[rowsKey] || []).some((r) => r[val] && !r.pendingAdd && !ids.has(r.id))) throw new RuleError(msg)
    }
  }
}

/** Service-level checks on a new request (UI checks them too). */
function assertMaySubmit(me, { clientId, category, changes, payload }) {
  if (category === 'New Prospect') {
    if (isLndRole(me.role) || (me.role !== 'Admin' && !hasSwitch('create_prospect'))) throw new RuleError('You do not have the Create Prospect permission. Ask Admin to enable it in User Access.')
    const owner = payload?.client?.assignedTo
    if (!canOwnRecords(db().userById(owner)) || (me.role !== 'Admin' && !visibleUserIds().includes(owner))) throw new RuleError('Choose an RM in your team as Assigned To.')
    assertRoom(owner) // 1500 checked at submission (D02 §4.11)
  } else {
    const c = db().clientById(clientId)
    if (!c || c.stage === 'Junk' || !canActOn(c)) throw new RuleError('You cannot change this record.')
    assertKeepsContact(c, changes)
    if (category === 'Group Member' && payload?.op === 'remove') {
      const leaving = payload.memberKeys || []
      const stays = payload.mode === 'together' || leaving.length === 1 ? ((payload.destination || payload.destinations?.[leaving[0]]) === 'Stay' ? 1 : 0) : leaving.filter((k) => payload.destinations?.[k] === 'Stay').length
      if (stays) assertRoom(c.assignedTo, stays)
    }
  }
  const added = category === 'New Prospect' ? payload?.client?.members : category === 'Group Member' && payload?.op === 'add' ? [payload.member] : null
  if (added) {
    assertNoDuplicate(added, clientId)
    // F3 runs first (assertCreatable, asynchronous); the request is refused if it has not
    if (!recentlyScreened(added)) throw new RuleError('The number check has not been run for these details. Please try again.')
  }
}

/**
/** Whether the signed-in user's requests go to someone above them. Admin, or anyone with nobody above them, adds directly
 *  (the buttons read "Add" / "Save" then, not "Send for Approval"; 29 Dec 2026). */
export const needsApprover = (userId = db().sessionUserId) => db().userById(userId)?.role !== 'Admin' && approvalChain(userId).length > 0

/** What a request is about: names, mobiles or emails. Deleting a mobile counts as mobiles, deleting an email as emails. */
const typesOf = (cats, changes = []) => new Set(cats.flatMap((x) => (x === 'Delete Mobile or Email' ? changes.filter((ch) => ch.kind === 'delete').map((ch) => (ch.section === 'email' ? 'Email' : 'Mobile')) : [x])))

/**
 * Submit a request. Requester = signed-in user. Admin's own changes apply directly ([CONFIRM] D03 §23.2), and so do the
 * changes of anyone with nobody above them.
 * Only one pending request per category per record (APP-010).
 */
export function submitRequest({ clientId = null, category, categories, changes = [], payload = null }) {
  const me = db().me
  const cats = categories || [category]
  if (clientId) {
    const mine = typesOf(cats, changes)
    const clash = pendingFor(clientId).flatMap((a) => [...typesOf(a.categories, a.changes)]).find((x) => mine.has(x))
    if (clash) throw new RuleError(`${clash === 'Email' ? 'An' : 'A'} ${clash.toLowerCase()} request is already pending for this record. Wait for it to finish.`)
  }
  assertMaySubmit(me, { clientId, category: cats[0], changes, payload })
  const req = { id: db().nextId('APR'), clientId, category: cats[0], categories: cats, changes, payload, requestedBy: me.id, requestedOn: now(), status: 'Pending', chain: [], history: [] }
  if (!needsApprover(me.id)) {
    applyRequest(req); req.status = 'Approved'; db().approvals.push(req)
    if (clientId) db().addActivity(clientId, 'approval', `changed: ${[...typesOf(cats, changes)].join(', ')}`) // nobody above them: no approval, but it is written down
    return req
  }
  req.chain = approvalChain(me.id).map((userId) => ({ userId, state: 'Waiting', at: null, edited: false }))
  db().approvals.push(req)
  activateNext(req)
  if (clientId) db().addActivity(clientId, 'approval', `sent ${cats.join(', ')} change for approval`)
  return req
}

/** Approve at the current level, optionally carrying the approver's edits forward (D03 §23.6). */
export function approve(req, editedChanges = null, editedPayload = null) {
  const step = currentStep(req)
  if (!step || step.userId !== db().sessionUserId) throw new RuleError('This request is not pending your approval.')
  if (editedChanges) { req.changes = editedChanges; step.edited = true }
  // a number or PAN the approver typed must have passed the existing-client check (assertApprovable, asynchronous)
  if (editedPayload?.client && req.category === 'New Prospect' && !sameValues(editedPayload.client.members, req.payload.client.members) && !recentlyScreened(editedPayload.client.members)) throw new RuleError('The number check has not been run for these details. Please try again.')
  if (editedPayload) { req.payload = editedPayload; step.edited = true }
  const before = req.chain.map((s) => ({ ...s }))
  step.state = 'Approved'; step.at = now()
  req.history.push({ userId: step.userId, action: 'Approved', at: now(), edited: step.edited })
  if (!activateNext(req)) {
    // may throw RuleError (e.g. 1500 at final approval): nothing is applied and the step stays pending, so it can be retried or rejected
    try { applyRequest(req) } catch (e) { req.chain = before; req.history.pop(); throw e }
    req.status = 'Approved'
    const c = req.clientId ? db().clientById(req.clientId) : null
    const memberName = req.changes?.[0]?.memberName || (c ? clientName(c) : fullName(req.payload?.client?.members?.[0] || {}))
    notify(req.requestedBy, 'N-26', `Your requested change to ${memberName}'s record was approved.`, c ? { path: `/record/${c.id}` } : { path: '/prospects' })
    if (c) db().addActivity(c.id, 'approval', `${req.categories.join(', ')} change approved by ${uname(step.userId)}`)
  } else if (req.clientId) db().addActivity(req.clientId, 'approval', `${req.categories.join(', ')} change approved by ${uname(step.userId)}, now with ${uname(currentStep(req)?.userId)}`)
}

export function reject(req) {
  const step = currentStep(req)
  if (!step || step.userId !== db().sessionUserId) throw new RuleError('This request is not pending your approval.')
  step.state = 'Rejected'; step.at = now(); req.status = 'Rejected'
  req.history.push({ userId: step.userId, action: 'Rejected', at: now() })
  const u = db().userById(step.userId)
  const c = req.clientId ? db().clientById(req.clientId) : null
  if (req.category === 'Group Member' && req.payload?.op === 'add') notify(req.requestedBy, 'N-25', `Your request to add ${fullName(req.payload.member)} as a Group Member under ${clientName(c)} was rejected by ${u.name} (${u.mhf_id}).`, { path: `/record/${c.id}` })
  else if (req.category === 'Group Member') notify(req.requestedBy, 'GM-REJ', `Your request to remove group members from ${clientName(c)}'s group was rejected by ${u.name} (${u.mhf_id}).`, { path: `/record/${c.id}` })
  else {
    const memberName = req.changes?.[0]?.memberName || (c ? clientName(c) : fullName(req.payload?.client?.members?.[0] || {}))
    notify(req.requestedBy, 'N-24', `Your requested change to ${memberName}'s record was rejected by ${u.name} (${u.mhf_id}).`, c ? { path: `/record/${c.id}` } : null)
  }
  // remove rows that were only pending additions
  if (c) for (const m of c.members) { m.contacts = m.contacts.filter((x) => !(x.pendingAdd && x.reqId === req.id)); m.emails = m.emails.filter((x) => !(x.pendingAdd && x.reqId === req.id)) }
  if (c) db().addActivity(c.id, 'approval', `${req.categories.join(', ')} change rejected by ${u.name}`)
}

function applyRequest(req) {
  const c = req.clientId ? db().clientById(req.clientId) : null
  if (req.category === 'New Prospect') {
    const nc = req.payload.client
    if (!canOwnRecords(db().userById(nc.assignedTo))) throw new RuleError('Choose an RM as Assigned to.')
    assertRoom(nc.assignedTo) // 1500 re-checked at final approval (D02 §4.11)
    assertNoDuplicate(nc.members, null, { pending: false })
    nc.stage = 'Prospect'; nc.takeoverDate = now(); nc.createdAt = now()
    db().clients.unshift(nc)
    db().addActivity(nc.id, 'stage', 'Prospect created (manual, approved)')
    return
  }
  if (req.category === 'Group Member' && req.payload.op === 'add') {
    assertNoDuplicate([req.payload.member], c.id, { pending: false })
    const n = c.members.length
    c.members.push({ ...req.payload.member, key: 'm' + Date.now(), label: `Group Member-${n}`, clientId: db().newClientId() })
    return
  }
  if (req.category === 'Group Member' && req.payload.op === 'remove') return applyRemoval(c, req.payload)
  assertKeepsContact(c, req.changes)
  const emailed = new Set()
  for (const ch of req.changes) {
    const m = c.members.find((x) => x.key === ch.memberKey); if (!m) continue
    if (ch.section === 'identity') m[ch.field] = ch.new
    if (ch.section === 'email' && ch.kind !== 'delete') emailed.add(ch.memberKey)
    if (ch.section === 'contact' || ch.section === 'email') {
      const rows = ch.section === 'contact' ? m.contacts : m.emails
      const row = rows.find((x) => x.id === ch.rowId)
      if (ch.kind === 'add' && row) { delete row.pendingAdd; delete row.reqId; if (ch.section === 'contact') row.mobile = ch.new; else row.email = ch.new }
      if (ch.kind === 'modify' && row) { if (ch.section === 'contact') row.mobile = ch.new; else row.email = ch.new }
      if (ch.kind === 'delete') { const i = rows.findIndex((x) => x.id === ch.rowId); if (i > -1) rows.splice(i, 1) }
    }
  }
  if (emailed.size) import('./meetings').then((M) => { for (const k of emailed) M.onEmailApproved(c.id, k) })
}

/** Remove group members (D03 §21). payload: { op:'remove', memberKeys, mode:'together'|'separate', primaryKey, destination, destinations } */
function applyRemoval(c, p) {
  if (!['Prospect', 'Lead'].includes(c.stage)) throw new RuleError('Group members can only be removed from a Prospect or Lead.') // a Registered marker is read-only and never becomes a Prospect (BRG-004)
  const leaving = c.members.filter((m) => p.memberKeys.includes(m.key) && !m.investor) // investors are never removed here
  // B2B: no family concept (P2a): the Investor Family branch (DECISION-17) is gone
  const stayStage = c.stage === 'Lead' ? 'Lead' : 'Prospect'
  const groups = p.mode === 'together' || leaving.length === 1
    ? [{ members: [...leaving].sort((a) => (a.key === p.primaryKey ? -1 : 1)), dest: p.destination || p.destinations?.[leaving[0].key] }]
    : leaving.map((m) => ({ members: [m], dest: p.destinations[m.key] }))
  const stayCount = groups.filter((g) => g.dest === 'Stay').length
  if (stayCount) assertRoom(c.assignedTo, stayCount)
  c.members = c.members.filter((m) => !p.memberKeys.includes(m.key))
  for (const g of groups) {
    const members = g.members.map((m, i) => ({ ...m, key: i === 0 ? 'p' : 'm' + i, relationship: i === 0 ? 'Primary' : m.relationship }))
    // The person who becomes primary keeps their own Client ID, which becomes the new record ID
    const nc = JSON.parse(JSON.stringify({ ...c, members, id: members[0].clientId || db().newClientId(), ownershipHistory: [], documents: [] }))
    // the removed people form a new record with a new internal key; nothing of the registration status is copied
    nc.familyId = newFamilyId(); delete nc.convertedAt; delete nc.convertedFromStage; delete nc.platformFamilyId; delete nc.investorActive; delete nc.selfRegistration
    nc.members[0].clientId = nc.id
    nc.counters = { notConnected: 0, notInterested: 0, releases: 0, poolCalls: 0 }
    db().clients.unshift(nc)
    if (g.dest === 'Stay') { nc.stage = stayStage; nc.takeoverDate = now() }
    else { nc.stage = 'Prospect'; releaseToPool(nc, 'Release to Pool') ; nc.counters.releases = 0 }
    db().addActivity(nc.id, 'stage', `Created from group removal of ${clientName(c)}`)
  }
}

/** Pending indicators for the Data tab (D03 §22.5). */
export function pendingChangeIndex(clientId) {
  const idx = {}
  for (const r of pendingFor(clientId)) for (const ch of r.changes || []) idx[`${ch.memberKey}:${ch.section}:${ch.field || ch.rowId}`] = { kind: ch.kind, req: r }
  return idx
}
