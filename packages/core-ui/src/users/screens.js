// Screen Access Privileges (SCR): the screens of both websites, and which of them a person may open.
// Pure functions: no store, no network. A screen toggle only NARROWS what the user type and sub type already allow
// (SCR-001). Personal settings live in user.overrides (keys 'scr:<Site>:<screen>'), sub-type defaults in the shared
// defaults table, and the result is saved on the person as `screensOff` (as `switches` is for the switches).
// Screen keys and paths match each website's NAV (src/services/access.js).

export const SITES = [{ key: 'Unregistered', label: 'Prospect B2B' }, { key: 'Registered', label: 'Registered B2B' }]
export const isLndRank = (r) => r === 'LND' || r === 'LNDL'

/** L&D users get a short sidebar (product owner, 28 Dec 2026): their own work only. Used by both sidebars and the form. */
export const LND_NAV = new Set(['notifications', 'dashboard', 'lnd', 'lnd-tracks', 'lnd-enrolments','events', 'calendar', 'tasks', 'broadcasts'])

const s = (key, label, path, desc, extra = {}) => ({ key, label, path, desc, ...extra })
const HOME = { key: 'home', label: 'Dashboard', items: [s('dashboard', 'Dashboard', '/dashboard', 'Numbers, needs-attention list and drill-downs')] }
const WORK = { key: 'work', label: 'Work', items: [
  s('notes', 'Notes', '/notes', 'Notes on records and personal notes'),
  s('tasks', 'Tasks', '/tasks', 'Task list'),
  s('events', 'Events', '/events', 'Follow-ups, meetings and bulk meet lists'),
  s('calendar', 'Calendar', '/calendar', 'Calendar of events'),
] }
const COMMS = { key: 'comms', label: 'Communication', items: [
  s('broadcasts', 'Broadcasts', '/broadcasts', 'Broadcast lists, requests and sent messages'),
  s('call-logs', 'Call Logs', '/call-logs', 'Calls made and received'),
  s('whatsapp-logs', 'WhatsApp Logs', '/whatsapp-logs', 'WhatsApp messages sent and received'),
  s('email-logs', 'Email Logs', '/email-logs', 'Emails sent and received'),
] }
// L&D = Tracks and Enrolments only (product owner, 28 Dec 2026): the Library's documents, links and tests moved to the
// Document Repository and Quiz, and Product updates became self-updating lists in Broadcasts.
const LND = { key: 'lnd', label: 'L&D', items: [
  s('lnd-tracks', 'Tracks', '/lnd/tracks', 'Learning tracks'),
  s('lnd-enrolments', 'Enrolments', '/lnd/enrolments', 'People on learning tracks'),
] }
/** L&D is ONE sidebar entry (product owner, 28 Dec 2026); its screens are the tabs inside the page. Each tab can still
 * be switched off per person in Screen Access. Returns the tabs this person may open, in order. */
export const LND_TABS = LND.items.map((i) => ({ ...i, section: i.path.split('/')[2] }))
export const lndTabsFor = (user, site) => (!user ? [] : LND_TABS.filter((t) => (!t.lndOnly || ['Admin', 'LND', 'LNDL'].includes(user.role)) && !user.screensOff?.includes(`scr:${site}:${t.key}`)))
const JUNK = s('junk', 'Junk', '/junk', 'Records moved to Junk (Admin)', { admin: true })

export const SCREENS = {
  Unregistered: [
    HOME,
    { key: 'records', label: 'Records', items: [
      s('pool', 'Pool', '/pool', 'The calling batch', { noLnd: true }),
      s('prospects', 'Prospects', '/prospects', 'Prospect list'),
      s('leads', 'Leads', '/leads', 'Lead list'),
      JUNK,
    ] },
    WORK, COMMS, LND,
  ],
  Registered: [
    HOME,
    { key: 'records', label: 'Records', items: [
      s('investors', 'Registered BAs', '/investors', 'BA list'),
      s('deals', 'Deals', '/deals', "The RM's planned business", { noLnd: true }),
      s('unassigned', 'Inactive BA Queue', '/unassigned', 'BAs waiting for an RM (Admin)', { admin: true }),
      JUNK,
    ] },
    WORK, COMMS, LND,
  ],
}

export const screenKey = (site, key) => `scr:${site}:${key}`
export const isScreenKey = (k) => String(k).startsWith('scr:')
export const ALL_SCREENS = SITES.flatMap((site) => SCREENS[site.key].flatMap((g) => g.items.map((i) => ({ ...i, id: screenKey(site.key, i.key), site: site.key, siteLabel: site.label }))))

/** The role ceiling (SCR-002): can this sub type ever see the screen? */
export function screenApplies(role, screen) {
  if (screen.admin && role !== 'Admin') return false
  if (isLndRank(role)) return !screen.noLnd && LND_NAV.has(screen.key)
  return !screen.lndOnly || role === 'Admin'
}
/** Sub-type default: on, unless Admin turned it off on the Sub-type defaults tab. */
export const screenDefault = (role, id, table = {}) => table?.[role]?.[id] ?? true // DEFAULT (confirm): every allowed screen starts on
/** { id: bool } for every screen the sub type may see. */
export function screenValues(role, overrides = {}, table = {}) {
  const out = {}
  for (const x of ALL_SCREENS) if (screenApplies(role, x)) out[x.id] = overrides?.[x.id] ?? screenDefault(role, x.id, table)
  return out
}
/** Personal settings: only what differs from the sub-type default. */
export function screenOverrides(role, values = {}, table = {}) {
  const out = {}
  for (const x of ALL_SCREENS) if (screenApplies(role, x) && values[x.id] !== undefined && !!values[x.id] !== !!screenDefault(role, x.id, table)) out[x.id] = !!values[x.id]
  return out
}
export const screensOffOf = (user, table = {}) => Object.entries(screenValues(user.role, user.overrides, table)).filter(([, v]) => !v).map(([k]) => k)

/** Sidebar: has Admin left this screen on for the person? (The role rules are applied by the sidebar itself.) */
export const screenVisible = (user, site, key) => !user?.screensOff?.includes(screenKey(site, key))
/** Router guard: true when the path belongs to a screen that is switched off for the person (SCR-003). */
export function screenBlocked(user, site, path) {
  if (!user?.screensOff?.length) return false
  const p = String(path).split('?')[0]
  return SCREENS[site].some((g) => g.items.some((i) => (p === i.path || p.startsWith(i.path + '/')) && !screenVisible(user, site, i.key)))
}
