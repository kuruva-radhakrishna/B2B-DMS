// User Management rules (B2B_09, X04), one copy for both websites. Pure functions: no store, no network.
// Stored role values stay 'IS' (shown RM), 'TL', 'VP', 'President', 'LND' (L&D Trainer), 'LNDL' (L&D Lead), 'Admin'.
// The UI calls the role the "User Sub Type" of a User Type (product owner, 28 Dec 2026); RANK_* names are kept in code.
import { ALL_SCREENS } from './screens.js'

export const ROLE_ORDER = ['IS', 'TL', 'VP', 'President', 'LND', 'LNDL', 'Admin']
export const RANK_LABEL = { IS: 'RM', TL: 'TL', VP: 'VP', President: 'President', LND: 'L&D Trainer', LNDL: 'L&D Lead', Admin: 'Admin' }
/** Position inside the user type: a person reports to a HIGHER position of the same type, or to an Admin (ROLE-002). */
export const RANK_LEVEL = { IS: 1, TL: 2, VP: 3, President: 4, LND: 1, LNDL: 2, Admin: 9 }

// B2B_09 §3.1. OQ-01: Manager / AVP are NOT in the ranks (default), so nothing here offers them.
export const USER_TYPES = [
  { key: 'Admin', label: 'Admin', who: 'Operations and system administrators', scope: 'All records on both servers', pool: 'Whole Pool, with search and bulk actions', ranks: ['Admin'] },
  { key: 'AO', label: 'Activation + Onboarding', who: 'RMs and their supervisors, who find, register and look after BAs', scope: 'Own records plus everyone below in the hierarchy', pool: 'Personal batch of 20', ranks: ['IS', 'TL', 'VP', 'President'] },
  { key: 'LND', label: 'L&D', who: 'Trainers who run meets, L&D content and learning tracks', scope: 'Only people who take part in meets or learning tracks they or their downline run (read-only)', pool: 'None', ranks: ['LND', 'LNDL'] },
]
export const typeOf = (role) => USER_TYPES.find((t) => t.ranks.includes(role))?.key || null
export const typeLabel = (role) => USER_TYPES.find((t) => t.ranks.includes(role))?.label || '-'
export const hasBookCode = (role) => typeOf(role) === 'AO'

// X06 USER_VALUES
export const SERVER_ACCESS = ['Unregistered', 'Registered', 'Both']
export const DATA_SCOPE = ['All', 'Team hierarchy', 'Own only']
/** Data scope of a role (shown on the form and the list). */
export const scopeOf = (role) => (role === 'Admin' ? 'All' : typeOf(role) === 'LND' ? 'Own only' : role === 'IS' ? 'Own only' : 'Team hierarchy')
export const defaultServerAccess = () => 'Both' // B2B_09 §3.4: Admin, Activation + Onboarding and L&D all default to both
export const AVAILABILITY = ['Present', 'Absent']

/** Does this server show the person's pages? serverAccess missing on an old record counts as Both. */
export function serverAllows(user, site) {
  const a = user?.serverAccess || 'Both'
  return a === 'Both' || a === site
}

// ---------------------------------------------------------------- switches (B2B_09 §9)
export const SWITCHES = [
  { key: 'wa_template', label: 'WhatsApp: Send Template', desc: 'Send an approved WhatsApp template while the 12-hour window is open, and meet invites, reminders and join links to individual participants.' },
  { key: 'wa_custom', label: 'WhatsApp: Send Custom Message', desc: 'Free text, only as a reply within 24 hours of the person\'s last message. Never for meet or track messages.' },
  { key: 'wa_document', label: 'WhatsApp: Send Documents', desc: 'Attach a document or a library item to a WhatsApp message the person may already send. Never widens when a message may be sent.' },
  { key: 'email_template', label: 'Email: Send Template', desc: 'As the WhatsApp template switch, for the Emails tab and meet emails.' },
  { key: 'email_custom', label: 'Email: Send Custom Message', desc: 'As the WhatsApp custom switch, for email. A reply to a person\'s email is a custom message.' },
  { key: 'create_prospect', label: 'Create Prospect', desc: '+ Create on the Prospect list. The new Prospect still goes through approval, the F3 check and the 1500 check.' },
  { key: 'play_recordings', label: 'Play Call Recordings', desc: 'The player in Call Details, for calls the person may already see. Never widens visibility.' },
  { key: 'create_meet', label: 'Create 1-Many Meet', desc: '+ Create Meet; create meets and occurrences, cancel and reschedule meets the person owns or hosts.' },
  { key: 'bulk_invites', label: 'Send Bulk Meet Invites', desc: 'Send invites and reminders to all or many registrants of an occurrence in one action, as templates.' },
  { key: 'lnd_manage', label: 'Manage L&D content & Tracks', desc: 'Add, version and archive B2B content in the Document Repository and Quiz, build tracks and manage product-update subscriptions. Off: view and share only.' },
]
export const SWITCH_KEYS = SWITCHES.map((s) => s.key)
const NA = null
// order of columns: IS, TL, VP, President, LND, LNDL, Admin (B2B_09 §9.3 = X04 SWITCHES). null = N/A: greyed, stays off.
const MATRIX = {
  wa_template: [1, 1, 1, 1, 1, 1, 0],
  wa_custom: [0, 0, 0, 0, NA, NA, 0],
  wa_document: [1, 1, 1, 1, NA, NA, 0],
  email_template: [1, 1, 1, 1, 1, 1, 0],
  email_custom: [0, 0, 0, 0, NA, NA, 0],
  create_prospect: [1, 1, 0, 0, NA, NA, 1],
  play_recordings: [0, 1, 1, 1, NA, NA, 1],
  create_meet: [NA, 1, 1, 1, 1, 1, 1],
  bulk_invites: [NA, 1, 1, 1, 1, 1, 1],
  lnd_manage: [NA, 0, 0, 0, 1, 1, 1],
}
/** Ceiling: true when the switch is N/A for this role (it stays off whatever the default or an override says). */
export const isNA = (role, key) => (MATRIX[key] ? MATRIX[key][ROLE_ORDER.indexOf(role)] === NA : false)
/** Built-in default of a switch (before Admin changes the defaults, §8.2). */
export const builtInDefault = (role, key) => { const v = MATRIX[key]?.[ROLE_ORDER.indexOf(role)]; return v === NA ? false : !!v }
/** Default of a switch for a role: Admin's changed default if there is one, else the built-in. `table` = { [role]: { [key]: bool } }. */
export function defaultOf(role, key, table = {}) {
  if (isNA(role, key)) return false
  const t = table?.[role]?.[key]
  return t === undefined ? builtInDefault(role, key) : !!t
}
/** The complete default set of a role (also the old keys other code still reads: dms, create_meeting_link). */
export function defaultSwitches(role, table = {}) {
  const out = { dms: true, create_meeting_link: role !== 'LND' ? true : true }
  for (const k of SWITCH_KEYS) out[k] = defaultOf(role, k, table)
  return out
}
/** Effective switches of a person: their override if they have one, otherwise the default of their rank; N/A stays off. */
export function effectiveSwitches(user, table = {}) {
  const ov = user.overrides || {}
  const out = { ...defaultSwitches(user.role, table) }
  if (typeof ov.dms === 'boolean') out.dms = ov.dms
  for (const k of SWITCH_KEYS) out[k] = isNA(user.role, k) ? false : typeof ov[k] === 'boolean' ? ov[k] : defaultOf(user.role, k, table)
  if (typeof user.switches?.create_meeting_link === 'boolean') out.create_meeting_link = user.switches.create_meeting_link
  return out
}
export const hasOverrides = (u) => Object.keys(u.overrides || {}).length > 0
/** Overrides that remain after setting `values`: a value equal to the default is not an override. */
export function overridesFor(role, values, table = {}) {
  const ov = {}
  if (values.dms === false) ov.dms = false
  for (const k of SWITCH_KEYS) if (!isNA(role, k) && !!values[k] !== defaultOf(role, k, table)) ov[k] = !!values[k]
  return ov
}

// ---------------------------------------------------------------- module matrix (B2B_09 §10.1, read-only summary)
export const MODULE_MATRIX = [
  ['Dashboard (both servers)', 'Own', 'Own + Team', 'Own + Team', 'Own + Team', 'L&D dashboard', 'L&D dashboard (team)', 'All'],
  ['Pool', 'Own batch of 20', 'Own + Team batches', 'Own + Team batches', 'Own + Team batches', 'N', 'N', 'Whole Pool, search, bulk'],
  ['Prospects / Leads / BAs', 'Own', 'Own + Team', 'Own + Team', 'Own + Team', 'Participants, read-only', 'Participants, read-only', 'All'],
  ['Portfolio & Insights tab', 'Own', 'Own + Team', 'Own + Team', 'Own + Team', 'N', 'N', 'All, incl. queue BAs'],
  ['Inactive BA Queue', 'N', 'N', 'N', 'N', 'N', 'N', 'Y'],
  ['Deals', 'Own', 'Own + Team', 'Own + Team', 'Own + Team', 'N', 'N', 'All'],
  ['Meets', 'Own records\' meets; caller', 'Own + Team; create with switch', 'Own + Team; create with switch', 'Own + Team; create with switch', 'Own meets; create with switch', 'Own + Team meets', 'All'],
  ['L&D content (Repository, Quiz)', 'View, share', 'View, share', 'View, share', 'View, share', 'Manage with switch', 'Manage with switch', 'Manage'],
  ['Learning Tracks', 'Enrol own records', 'Enrol own + team records', 'Enrol own + team records', 'Enrol own + team records', 'Own tracks; manage with switch', 'Own + Team tracks', 'All'],
  ['Notes', 'Own', 'Own + read team', 'Own + read team', 'Own + read team', 'Own', 'Own + read team', 'Read all'],
  ['Tasks', 'Own', 'Own and team', 'Own and team', 'Own and team', 'Own', 'Own and team', 'All'],
  ['Events and Calendar', 'Own', 'Own + Team', 'Own + Team', 'Own + Team', 'Own, incl. meet occurrences', 'Own + Team', 'All'],
  ['Call Logs', 'Own', 'Own + Team', 'Own + Team', 'Own + Team', 'Own (meet calls)', 'Own + Team', 'All'],
  ['WhatsApp and Email Logs', 'Own', 'Own + Team', 'Own + Team', 'Own + Team', 'Own (meet and track templates)', 'Own + Team', 'All'],
  ['Junk, Import, Pool Source Visibility, RM Mapping, Exceptions, Bridge, User Management', 'N', 'N', 'N', 'N', 'N', 'N', 'Y'],
]
export const MATRIX_HEAD = ['Module', 'RM', 'TL', 'VP', 'President', 'L&D Trainer', 'L&D Lead', 'Admin']

// ---------------------------------------------------------------- hierarchy (B2B_09 §3.2, §5.2)
export function downlineIds(users, id) {
  const by = new Map()
  for (const u of users) (by.get(u.reportsTo) || by.set(u.reportsTo, []).get(u.reportsTo)).push(u.id)
  const out = []; const seen = new Set([id])
  const walk = (x) => (by.get(x) || []).forEach((c) => { if (seen.has(c)) return; seen.add(c); out.push(c); walk(c) })
  walk(id)
  return out
}
/** '' when `managerId` may become the reports-to of `user`, else the reason (never a cycle, never an Inactive manager). */
export function reportsToError(users, user, managerId) {
  if (user.role === 'Admin') return managerId ? 'An Admin reports to no one.' : ''
  if (!managerId) return 'Lead User ID is required.'
  const m = users.find((x) => x.id === managerId)
  if (!m) return 'Lead User ID not found.'
  if (m.id === user.id) return `${user.name} can't report to themselves.`
  if (downlineIds(users, user.id).includes(m.id)) return `${m.name} is below ${user.name} and can't become the manager.`
  if (!m.active) return `${m.name} is Inactive and can't be a manager.`
  if (m.role !== 'Admin') {
    if (typeOf(m.role) !== typeOf(user.role)) return `${m.name} is in another user type. Choose a person of the same type, or an Admin.`
    if (RANK_LEVEL[m.role] <= RANK_LEVEL[user.role]) return `${m.name} (${RANK_LABEL[m.role]}) is not above ${user.name} (${RANK_LABEL[user.role]}).`
  }
  return ''
}
export const managerOptions = (users, user) => users.filter((m) => m.id !== user.id && !reportsToError(users, user, m.id))

// ---------------------------------------------------------------- BackOffice fields (UM-001..UM-007, Figma Edit User)
export const PAN_RE = /^[A-Z]{3}[PCHGJLFT][A-Z][0-9]{4}[A-Z]$/ // BO-UC 3.1: AAAAA9999A, 4th letter is the holder type
export const PAN_INVALID = 'Please Enter Valid PAN' // BO-UC 3.1
export const PAN_TAKEN = 'This PAN already exist in the system' // BO-UC 3.1
export const IPV4_RE = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/
// BRANCH IS SWITCHED OFF (product owner, 28 Dec 2026: "remove branches for now"). To bring it back, set this to true (and the
// same flag in services/bridge/server.mjs), and put `branch: branchForTeam(...)` back in scripts/seedgen/shared.mjs
// userExtras. The flag guards the form field, user view, list column and filter, the Branches tab, validation and audit.
export const BRANCHES_ON = false
export const DEFAULT_BRANCHES = [ // DEFAULT (confirm): the starting Branch master
  { id: 'br_mumbai', name: 'Mumbai HO', active: true },
  { id: 'br_delhi', name: 'Delhi', active: true },
  { id: 'br_bengaluru', name: 'Bengaluru', active: true },
  { id: 'br_pune', name: 'Pune', active: true },
  { id: 'br_kolkata', name: 'Kolkata', active: true },
]
const BRANCH_OF_TEAM = { 'Activation North': 'br_delhi', 'Activation South': 'br_bengaluru' } // DEFAULT (confirm): every other team is Mumbai HO
export const branchForTeam = (team) => BRANCH_OF_TEAM[team] || 'br_mumbai'
export const branchName = (branches, id) => branches?.find((b) => b.id === id)?.name || '-'
/** A branch or IP address used by an Active person can't be deactivated (UM-005). DEFAULT (confirm): Inactive people don't count. */
export const branchUsers = (users, id) => users.filter((u) => u.active && u.branch === id)
export const ipUsers = (users, id) => users.filter((u) => u.active && u.ipCheck && (u.ipAddresses || []).includes(id))

const six = (n) => String(n).padStart(6, '0')
/** UM-001: the next User ID is above every ID ever given (people are never deleted, so none is reused). */
export const nextUserId = (users) => six(Math.max(100000, ...users.map((u) => Number(u.userId) || 0)) + 1)
/** A made-up but well-formed PAN, different for every User ID (demo data only: starts ZZ). */
export function syntheticPan(userId) {
  const n = Number(userId) || 0; const hi = Math.floor(n / 10000); const L = (x) => String.fromCharCode(65 + (x % 26))
  return `ZZ${L(Math.floor(hi / 26))}P${L(hi)}${String(n % 10000).padStart(4, '0')}Z`
}
const syntheticJoinDate = (userId) => new Date(Date.UTC(2023, 0, 2) + ((Number(userId) || 0) % 700) * 86400000).toISOString().slice(0, 10)
export const maskPan = (pan) => (pan ? '••••••' + String(pan).slice(-4) : '-')
/** Fills the BackOffice fields on people saved before they existed. Deterministic (both websites get the same values);
 *  never changes a value that is there. Returns how many values were filled. */
export function normaliseUsers(users) {
  let n = 0
  const used = new Set(users.map((u) => u.userId).filter(Boolean))
  const set = (u, k, v) => { u[k] = v; n++ }
  for (const u of [...users].sort((a, b) => String(a.mhf_id || a.id).localeCompare(String(b.mhf_id || b.id)))) {
    if (!u.userId) {
      let id = Number(String(u.mhf_id || '').replace(/\D/g, '').slice(-6)) || 100001
      while (used.has(six(id))) id++
      used.add(six(id)); set(u, 'userId', six(id))
    }
    if (!PAN_RE.test(u.pan || '')) set(u, 'pan', syntheticPan(u.userId)) // BO-UC 3.1: missing or breaks the format
    if (u.dateOfJoining === undefined) set(u, 'dateOfJoining', syntheticJoinDate(u.userId)) // DEFAULT (confirm): a made-up past date for people saved before the field
    if (typeof u.disableLogin !== 'boolean') set(u, 'disableLogin', false)
    if (typeof u.ipCheck !== 'boolean') set(u, 'ipCheck', false)
    if (!Array.isArray(u.ipAddresses)) set(u, 'ipAddresses', [])
    if (!Array.isArray(u.screensOff)) set(u, 'screensOff', [])
  }
  return n
}
/** UM-006: 'Disable Login = Yes' blocks sign-in; the record stays. */
export const canSignIn = (u) => !!u && !!u.active && !u.disableLogin
/** BO-UC 3.1: at least 8 characters with a letter and a number. Shown once on "User ID Success", never stored (UM-007). DEFAULT (confirm): 10 characters, no look-alikes. */
export function generatePassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789', '@#$%&*']
  const rnd = (n) => globalThis.crypto.getRandomValues(new Uint32Array(1))[0] % n
  const out = sets.map((x) => x[rnd(x.length)])
  while (out.length < 10) { const x = sets[rnd(3)]; out.push(x[rnd(x.length)]) }
  for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]] }
  return out.join('')
}

// ---------------------------------------------------------------- profile validation (B2B_09 §6.2)
export const NAME_RE = /^(?=(?: *[A-Za-z]){2})[A-Za-z ]{2,80}$/ // BO-UC 3.1: only alphabets (and spaces)
export const EMAIL_INVALID = 'Please enter a valid Email ID' // BO-UC 3.1
export const MOBILE_INVALID = 'Please enter a valid 10-digit phone number' // BO-UC 3.1
export const MHF_RE = /^MHF\d{6}$/
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const MOBILE_RE = /^[6-9]\d{9}$/
/** 'YYYY-MM-DD' of a time, local. */
export const isoDay = (t = Date.now()) => { const x = new Date(t); const p = (n) => String(n).padStart(2, '0'); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}` }
export const dayLabel = (d) => (d ? String(d).split('-').reverse().join('-') : '-')
/** BO-UC 3.1: mandatory for Activation + Onboarding (the doc's "Relationship Manager"), never after today. */
export function joiningError(role, date, today = isoDay()) {
  if (!date) return typeOf(role) === 'AO' ? 'Date of Joining is required.' : ''
  return date > today ? "Date of Joining can't be after today." : ''
}
/** BO-UC 4.1: mandatory on deactivation and not before the Date of Joining. */
export function exitError(exit, joined) {
  if (!exit) return 'Date of Exit is required.'
  return joined && exit < joined ? `Date of Exit can't be before the Date of Joining (${dayLabel(joined)}).` : ''
}
/** BO-UC 4.1: the new Lead of a team member is never someone below the person being replaced. */
export function handoverLeadError(users, fromId, reportId, leadId) {
  const list = users.map((x) => (x.id === fromId ? { ...x, active: false } : x))
  if (downlineIds(users, fromId).includes(leadId)) return `${users.find((x) => x.id === leadId)?.name} is in this user's team. Choose a Lead from outside it.`
  return reportsToError(list, list.find((x) => x.id === reportId), leadId)
}
/** BO-UC 5: who asked for the change. */
export function requestedByErrors({ name, email }) {
  const e = {}; const n = String(name || '').trim()
  if (!n) e.name = 'Requested By Name is required.'
  else if (n.length < 3 || !/^[A-Za-z .]+$/.test(n) || !/[A-Za-z]/.test(n)) e.name = 'At least 3 characters: letters, spaces and dots only.'
  if (!EMAIL_RE.test(String(email || '').trim())) e.email = EMAIL_INVALID
  return e
}
/** Names of the form fields, for the "Alert" list (BO-UC 3.1). */
// ---------------------------------------------------------------- team (product owner, 28 Dec 2026)
// A person belongs to EITHER their own team OR the team of someone directly or indirectly above them in the reports-to
// chain. Stored as `teamOf` = the user id of the team's leader (own id = own team); a team is named after its leader.
/** Stands for the person's own id in a form for someone who has no id yet. */
export const NEW_ID = '(new)'
/** The ids above a person, from their reports-to upwards. */
export function chainIds(users, user) {
  const out = []; const seen = new Set([user.id])
  for (let id = user.reportsTo; id && !seen.has(id); ) { const m = users.find((x) => x.id === id); if (!m) break; seen.add(id); out.push(id); id = m.reportsTo }
  return out
}
/** The only allowed values of `teamOf`: own team, or the team of anyone up the chain. */
export const teamOptionIds = (users, user) => [user.id || NEW_ID, ...(user.role === 'Admin' ? [] : chainIds(users, user))]
/** The team of a person who has no choice stored (realistic teams, product owner 28 Dec 2026: not one team per senior):
 *  - the first Team Leader or L&D Lead at or above them (RM teams; the L&D team with its trainers);
 *  - otherwise the most senior person above them below Admin (the President's leadership team: President + VPs);
 *  - Admin: own. */
export function defaultTeamOf(userById, user) {
  if (user.role === 'Admin') return user.id || NEW_ID
  let top = user
  for (let u = user, i = 0; u && i < 8; i++) {
    if (u.teamName || u.role === 'TL' || u.role === 'LNDL') return u.id || NEW_ID
    if (u.role !== 'Admin') top = u
    u = userById(u.reportsTo)
  }
  return top.id || NEW_ID
}
export const teamIdOf = (userById, user) => (user.teamOf && (user.teamOf === user.id || userById(user.teamOf)) ? user.teamOf : defaultTeamOf(userById, user))
/** "<Name>'s team" of a leader (a named team keeps its name). */
/** Teams worth listing in filters and legends: those with at least one active person who can sign in (an inactive leader's empty team is hidden). */
export const liveTeamIds = (users, userById) => [...new Set(users.filter(canSignIn).map((u) => teamIdOf(userById, u)))]
export const teamLabel = (leader) => (leader ? leader.teamName || `${leader.name}'s team` : '-')
/** Active people whose stored team leader is no longer above them: [{ user, teamOf }] with the default for the new chain.
 *  `ids` limits the check to the people whose chain may have changed. */
export function staleTeams(users, ids) {
  const byId = (id) => users.find((u) => u.id === id); const only = new Set(ids)
  return users.filter((u) => only.has(u.id) && u.active && u.teamOf && !teamOptionIds(users, u).includes(u.teamOf)).map((u) => ({ user: u, teamOf: defaultTeamOf(byId, u) }))
}
/** The team the dashboards group a person under. A President, VP, L&D person or Admin in their own team stays in the one
 *  "Management" group, as before the field existed. */
export function teamOf(userById, uid) {
  const u = userById(uid)
  if (!u) return 'Management'
  const id = teamIdOf(userById, u); const leader = userById(id) || u
  // a team led by someone outside the RM ranks (Admin, President, VP, L&D) is the dashboards' one "Management" group
  if (!leader.teamName && !['IS', 'TL'].includes(leader.role)) return 'Management'
  return teamLabel(leader)
}
export const FIELD_LABELS = { pan: 'User PAN', name: 'User Name', role: 'User Sub Type', reportsTo: 'Lead User ID', dateOfJoining: 'Date of Joining', email: 'Authorization Email', mobile: 'Authorization Mobile', mhf_id: 'MHF ID', employeeId: 'Employee ID', teamOf: 'Team', serverAccess: 'Server access', branch: 'Branch', disableLogin: 'Disable Login', ipCheck: 'IP Check', ipAddresses: 'IP Address' }
/** BO Login: User ID or PAN; MHF ID too, for the demo users list. */
export function findByLogin(users, value) {
  const v = String(value || '').trim().toLowerCase()
  return v ? users.find((u) => [u.userId, u.pan, u.mhf_id].some((x) => String(x || '').toLowerCase() === v)) : undefined
}
/** Field errors { field: message } for a profile; `users` is the whole list, `editingId` null for a new user. */
export function validateProfile(f, users, editingId, { branches = DEFAULT_BRANCHES, today = isoDay() } = {}) {
  const e = {}; const others = users.filter((u) => u.id !== editingId)
  const clash = (field, v, activeOnly) => others.find((u) => (!activeOnly || u.active) && String(u[field] || '').toLowerCase() === String(v).toLowerCase())
  const tag = (u) => `${u.name}${u.active ? '' : ' (Inactive)'}`
  if (!NAME_RE.test(String(f.name || '').trim())) e.name = 'User Name: only alphabets (letters and spaces), at least 2 letters.'
  if (!MHF_RE.test(String(f.mhf_id || ''))) e.mhf_id = 'MHF ID must be MHF followed by 6 digits, for example MHF500031.'
  else if (clash('mhf_id', f.mhf_id)) e.mhf_id = `This MHF ID already belongs to ${tag(clash('mhf_id', f.mhf_id))}.`
  if (!String(f.employeeId || '').trim()) e.employeeId = 'Employee ID is required.'
  else if (clash('employeeId', String(f.employeeId).trim())) e.employeeId = `This Employee ID already belongs to ${tag(clash('employeeId', String(f.employeeId).trim()))}.`
  if (!EMAIL_RE.test(String(f.email || '').trim())) e.email = EMAIL_INVALID
  else if (clash('email', String(f.email).trim())) e.email = `This email already belongs to ${tag(clash('email', String(f.email).trim()))}.`
  if (!MOBILE_RE.test(String(f.mobile || ''))) e.mobile = MOBILE_INVALID
  else if (clash('mobile', f.mobile, true)) e.mobile = `This mobile belongs to ${tag(clash('mobile', f.mobile, true))}.`
  // PAN is unique across everyone, Active or not (UM-002)
  if (!PAN_RE.test(String(f.pan || ''))) e.pan = PAN_INVALID
  else if (clash('pan', f.pan)) e.pan = PAN_TAKEN // Active or Inactive
  const doj = joiningError(f.role, f.dateOfJoining, today)
  if (doj) e.dateOfJoining = doj
  const was = users.find((u) => u.id === editingId)
  if (BRANCHES_ON) { // Branch is optional (product owner, 28 Dec 2026)
    const branch = branches.find((b) => b.id === f.branch)
    if (f.branch && !branch) e.branch = 'Choose a branch from the list.'
    else if (branch && !branch.active && was?.branch !== f.branch) e.branch = `${branch.name} is deactivated. Choose another branch.`
  }
  if (typeof f.disableLogin !== 'boolean') e.disableLogin = 'Choose Yes or No.'
  else if (f.disableLogin && was?.role === 'Admin' && !users.some((u) => u.id !== editingId && u.role === 'Admin' && canSignIn(u))) e.disableLogin = "The last Admin who can sign in can't be disabled."
  if (typeof f.ipCheck !== 'boolean') e.ipCheck = 'Choose Yes or No.'
  else if (f.ipCheck && !(f.ipAddresses || []).length) e.ipAddresses = 'Select at least one IP address.' // DEFAULT (confirm)
  if (!ROLE_ORDER.includes(f.role)) e.role = 'Choose a user type and sub type.'
  if (!SERVER_ACCESS.includes(f.serverAccess)) e.serverAccess = 'Choose the server access.'
  // own team, or the team of someone above in the chain (product owner, 28 Dec 2026)
  if (!teamOptionIds(users, { ...f, id: editingId || NEW_ID }).includes(f.teamOf)) e.teamOf = 'Choose the team again: own team, or the team of someone above in the reports-to chain.'
  if (f.role && f.role !== 'Admin') {
    const r = reportsToError(users, { ...f, id: editingId || '(new)' }, f.reportsTo)
    if (r) e.reportsTo = r
  }
  return e
}

// ---------------------------------------------------------------- audit helper
/** Entries (one per changed field) for the audit log: [{ type, field, old, new }]. */
export function diffUser(before, after, { branches = DEFAULT_BRANCHES, ips = [], teamName = (id) => id } = {}) {
  const out = []
  const add = (type, field, o, n) => { if (String(o ?? '') !== String(n ?? '')) out.push({ type, field, old: o ?? '', new: n ?? '' }) }
  const yn = (v) => (v ? 'Yes' : 'No')
  const ipText = (list) => (list || []).map((id) => ips.find((x) => x.id === id)?.ip || id).join(', ')
  add('Profile', 'User ID', before.userId, after.userId)
  add('Profile', 'User PAN', before.pan && maskPan(before.pan), after.pan && maskPan(after.pan)) // DEFAULT (confirm): PAN is masked in the audit log
  add('Profile', 'Name', before.name, after.name)
  add('Profile', 'Employee ID', before.employeeId, after.employeeId)
  add('Profile', 'Authorization Email', before.email, after.email)
  add('Profile', 'Authorization Mobile', before.mobile, after.mobile)
  add('Profile', 'Date of Joining', before.dateOfJoining, after.dateOfJoining)
  add('Profile', 'Date of Exit', before.dateOfExit, after.dateOfExit)
  if (BRANCHES_ON) add('Profile', 'Branch', before.branch && branchName(branches, before.branch), after.branch && branchName(branches, after.branch))
  add('Login', 'Disable Login', yn(before.disableLogin), yn(after.disableLogin))
  add('Login', 'IP Check', yn(before.ipCheck), yn(after.ipCheck))
  add('Login', 'IP Address', ipText(before.ipAddresses), ipText(after.ipAddresses))
  const off = (u) => new Set(u.screensOff || [])
  for (const x of ALL_SCREENS) if (off(before).has(x.id) !== off(after).has(x.id)) out.push({ type: 'Screen Access', field: `${x.siteLabel}: ${x.label}`, old: off(before).has(x.id) ? 'Off' : 'On', new: off(after).has(x.id) ? 'Off' : 'On' })
  if (typeOf(before.role) !== typeOf(after.role)) add('Type or Sub Type', 'User Type', typeLabel(before.role), typeLabel(after.role))
  add('Type or Sub Type', 'User Sub Type', RANK_LABEL[before.role], RANK_LABEL[after.role])
  add('Reports-to', 'Lead User', before.reportsTo, after.reportsTo)
  add('Team', 'Team', before.teamOf && teamName(before.teamOf), after.teamOf && teamName(after.teamOf))
  add('Server Access', 'Server Access', before.serverAccess || 'Both', after.serverAccess)
  add('Availability', 'Availability', before.availability, after.availability)
  for (const k of ['dms', ...SWITCH_KEYS]) {
    const o = before.switches?.[k]; const n = after.switches?.[k]
    if (!!o !== !!n) out.push({ type: 'Switch', field: SWITCHES.find((s) => s.key === k)?.label || 'DMS', old: o ? 'On' : 'Off', new: n ? 'On' : 'Off' })
  }
  return out
}
