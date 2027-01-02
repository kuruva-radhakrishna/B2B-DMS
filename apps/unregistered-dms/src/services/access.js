// Roles, hierarchy visibility and module access.
// Sources: DMS_01 §4 (ROLE-001..008), DMS_X04 MODULE_ACCESS / ACTIONS, GEN-002, GEN-004, GEN-006.
import { useDb } from '@/stores/db'
import { serverAllows } from '@mh/core-ui/users/rules.js'
import { screenBlocked } from '@mh/core-ui/users/screens.js'
import { isVideoType } from '@mh/core-ui/meet/rules.js'

export function me() { return useDb().me }
export function role() { return useDb().me?.role }
export const isAdmin = () => role() === 'Admin'
export const isIS = () => role() === 'IS'
export const isLndRole = (r) => r === 'LND' || r === 'LNDL'
/** Only the RM ranks may own records: L&D have no book of their own (ROLE-004, X04). */
export const canOwnRecords = (u) => !!u && ['IS', 'TL', 'VP', 'President'].includes(u.role)
/** TL and above see supervisor-only columns: Assigned To, Source IS, Data Code (GEN-006) */
export const isSupervisor = () => ['TL', 'VP', 'President', 'Admin'].includes(role())

/** All users below `userId` in the reports-to tree (downline). */
// people grouped by who they report to, built once per run (with 200+ people the old walk re-read the whole user
// list for every person in the tree, on every check); same answer, same order
let reportsCache = null
function reportsTo() {
  if (!reportsCache) {
    reportsCache = new Map()
    for (const u of useDb().users) (reportsCache.get(u.reportsTo) || reportsCache.set(u.reportsTo, []).get(u.reportsTo)).push(u.id)
    queueMicrotask(() => { reportsCache = null })
  }
  return reportsCache
}
export function downline(userId) {
  const by = reportsTo()
  const out = []
  const walk = (id) => (by.get(id) || []).forEach((u) => { out.push(u); walk(u) })
  walk(userId)
  return out
}
/** Own + downline user ids (ROLE-002). Admin sees everyone. */
export function visibleUserIds() {
  const db = useDb(); const u = db.me
  if (!u) return []
  if (u.role === 'Admin') return db.users.map((x) => x.id)
  return [u.id, ...downline(u.id)]
}
export function canSeeOwner(ownerId) { return isAdmin() || visibleUserIds().includes(ownerId) }

/** Approval chain = requester's real reports-to chain up to the top (APP-003, D03 §23.2). */
export function approvalChain(requesterId) {
  const db = useDb(); const chain = []
  let u = db.userById(requesterId)
  while (u && u.reportsTo) { chain.push(u.reportsTo); u = db.userById(u.reportsTo) }
  // L&D Lead is never an approver: the chain is the requester's Activation + Onboarding chain only (B2B_08, ROLE-002)
  return chain.filter((id) => !['LND', 'LNDL'].includes(db.userById(id)?.role))
}

// A website can let more people open a record read-only (L&D: people on tracks they run). Set by services/lnd.js.
let openHook = null
export function registerOpenHook(fn) { openHook = fn }

// Sidebar modules in GEN-002 order (+ Events home from Figma 24661, + Junk from DMS_01 §5.3)
export const NAV = [
  { key: 'notifications', label: 'Notifications', icon: 'lucide-bell', action: 'notifications' },
  { key: 'dashboard', label: 'Dashboard', icon: 'lucide-layout-dashboard', to: '/dashboard' },
  { key: 'pool', label: 'Pool', icon: 'lucide-users-round', to: '/pool', noLnd: true }, // L&D: no Pool (X04 MODULE_ACCESS)
  { key: 'prospects', label: 'Prospects', icon: 'lucide-users', to: '/prospects' },
  { key: 'leads', label: 'Leads', icon: 'lucide-user', to: '/leads' },
  // Registered BAs is NOT in this sidebar (product owner, 28 Dec 2026): Prospect B2B works unregistered people only. The
  // Registered markers stay in the data (they stop a registered BA being imported into the Pool again) and Find a client
  // still opens them read-only at /investor-family.
  { key: 'broadcasts', label: 'Broadcasts', icon: 'lucide-megaphone', to: '/broadcasts' },
  // L&D (B2B_08): ONE entry (product owner, 28 Dec 2026); Library, Tracks, Enrolments, Product updates are tabs inside
  { key: 'lnd', label: 'L&D', icon: 'lucide-graduation-cap', to: '/lnd' },
  { key: 'notes', label: 'Notes', icon: 'lucide-file-text', to: '/notes' },
  { key: 'tasks', label: 'Tasks', icon: 'lucide-circle-check', to: '/tasks' },
  { key: 'events', label: 'Events', icon: 'lucide-calendar-clock', to: '/events' },
  { key: 'calendar', label: 'Calendar', icon: 'lucide-calendar', to: '/calendar' },
  { key: 'call-logs', label: 'Call Logs', icon: 'lucide-phone', to: '/call-logs' },
  { key: 'whatsapp-logs', label: 'WhatsApp Logs', icon: 'icon-whatsapp', to: '/whatsapp-logs' },
  { key: 'email-logs', label: 'Email Logs', icon: 'lucide-mail', to: '/email-logs' },
  // Document Repository and Circulars are not here: they are the icons at the top right of every page (HeaderTools)
  { key: 'junk', label: 'Junk', icon: 'lucide-trash-2', to: '/junk', admin: true, bottom: true }, // pinned above Collapse, red icon
]
// Settings modal, grouped as in Frappe CRM Settings.vue (product owner, 06 Nov 2026).
// User Configuration is for everyone; the rest is Admin-only (ROLE-004; D06 admin screens have no switch, §9).
export const SETTINGS_TABS = [
  { label: 'User Configuration', items: [
    { key: 'profile', label: 'Profile', icon: 'lucide-circle-user' },
    { key: 'preferences', label: 'Preferences', icon: 'lucide-sliders-horizontal' },
  ] },
  { label: 'System Configuration', admin: true, items: [
    { key: 'defaults', label: 'Defaults', icon: 'lucide-monitor-cog' },
    { key: 'calendar', label: 'Calendar', icon: 'lucide-calendar' },
    { key: 'broadcasts', label: 'Broadcasts', icon: 'lucide-megaphone' }, // docs/BROADCAST_V2.md
    { key: 'meetings', label: 'Meetings', icon: 'lucide-video' },
  ] },
  { label: 'User Management', admin: true, items: [
    { key: 'users', label: 'User Access', icon: 'lucide-user-cog', to: '/users' }, // full page
  ] },
  { label: 'Email', admin: true, items: [
    { key: 'templates', label: 'Templates', icon: 'lucide-mail' },
  ] },
  { label: 'DMS Operations', admin: true, items: [
    { key: 'is-mapping', label: 'RM Mapping', icon: 'lucide-arrow-left-right' },
    { key: 'pool-sources', label: 'Pool Source Visibility', icon: 'lucide-eye' },
    { key: 'import', label: 'Data Import', icon: 'lucide-upload' },
  ] },
]
export const SETTINGS_PAGES = SETTINGS_TABS.flatMap((t) => t.items.map((i) => ({ ...i, admin: !!t.admin })))

/** Route-level guard (GEN-004). Returns true when the module is permitted for the signed-in role. */
export function canAccessPath(path) {
  const db = useDb(); const u = db.me
  if (!u) return false
  if (!u.switches?.dms) return false // D06 §9.5 main switch off -> no access
  if (!u.active || !serverAllows(u, 'Unregistered')) return false // inactive, or no server access to this website (B2B_09 §3.4, USR-008): the session ends at the next action
  if (u.disableLogin) return false // UM-006
  if (path === '/users' || path.startsWith('/users/') || path.startsWith('/users?')) return u.role === 'Admin'
  if (screenBlocked(u, 'Unregistered', path)) return false // Screen Access Privileges (SCR-003): narrows only, the role rules below still apply
  if (path.startsWith('/settings')) {
    const key = path.split('/')[2] || 'profile'
    const page = SETTINGS_PAGES.find((p) => p.key === key)
    return !!page && (!page.admin || u.role === 'Admin')
  }
  if (path.startsWith('/junk')) return u.role === 'Admin'
  if (/^\/(call|whatsapp|email)-logs/.test(path) && isLndRole(u.role)) return false // L&D: no logs (X04 MODULE_ACCESS)
  if (path.startsWith('/pool') && isLndRole(u.role)) return false // L&D: no Pool (X04 MODULE_ACCESS)
  if (/^\/events\/bulk\/(new|[^/]+\/(edit|duplicate))(\?|$)/.test(path)) return u.role === 'Admin' // create / edit / duplicate a bulk meet (product owner, 28 Dec 2026: bulk meets live in Events, Defaults included)
  if (path.startsWith('/exceptions')) return u.role === 'Admin' // Dashboard drill-down, Admin operations
  return true
}

/** Can the signed-in user change this event: its maker, the client's RM, the people above them, Admin; for a meeting, the people in it too. */
export function mayManageEvent(e) {
  const db = useDb(); const id = db.sessionUserId; if (!id || !e) return false
  if (isAdmin() || e.createdBy === id) return true
  const c = e.clientId ? db.clientById(e.clientId) : null
  const meeting = e.type !== 'Bulk Meet' && (isVideoType(e.type) || e.type === 'In-Person Meeting' || (!!e.meeting && e.meeting.kind !== 'monthly'))
  if ((!c || meeting) && (e.attendees || []).includes(id)) return true
  if (!c) return false
  return c.assignedTo === id || (!!c.assignedTo && approvalChain(c.assignedTo).includes(id)) || (!!e.createdBy && approvalChain(e.createdBy).includes(id))
}

/** Per-user switch (D06 §9.6). Switches of the acting person count (§9.7). */
export function hasSwitch(key) { const u = me(); return !!(u?.switches?.dms && u.switches[key]) }

/** Can the signed-in user open a client's record (the record page, Referred by, Find a client): owner + downline + Admin;
 * Pool: the batch holder, Admin or the holder's seniors (an unbatched Pool record: anyone); Junk: Admin.
 * Registered: Admin, the RM who registered it (registeredBy) and that person's seniors. */
export function canOpenClient(c) {
  if (!c) return false
  if (isAdmin()) return true
  if (isLndRole(role())) return !!openHook?.(c) // ROLE-004: L&D open participants' records only
  if (openHook && openHook(c)) return true
  if (c.stage === 'Registered') return visibleUserIds().includes(c.registeredBy || c.assignedTo) // B2B: no family concept (P2a)
  if (c.stage === 'Junk') return false
  if (c.stage === 'Pool') return !isLndRole(role()) && (!c.batchOf || visibleUserIds().includes(c.batchOf)) // L&D: no Pool
  return visibleUserIds().includes(c.assignedTo)
}

/** Can the signed-in user act on a client (owner, senior in chain, Admin, or holder of the Pool batch). */
export function canActOn(client) {
  const u = me(); if (!u || !client) return false
  // B2B: no family concept (P2a): a Registered marker (or a record waiting for Investor DMS) is read-only for everyone, Admin included
  if (client.stage === 'Registered' || (client.members.length && client.members.every((m) => m.investor))) return false
  if (client.stage === 'Junk') return false // read-only for Admin too: restore or convert it from the Junk page first
  if (u.role === 'Admin') return true
  if (isLndRole(u.role)) return false // ROLE-004: L&D are read-only on records
  if (client.stage === 'Pool') return client.batchOf === u.id && !client.poolHold
  return visibleUserIds().includes(client.assignedTo)
}
