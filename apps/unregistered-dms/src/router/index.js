import { createRouter, createWebHashHistory } from 'vue-router'
import { useDb } from '@/stores/db'
import { canAccessPath, NAV } from '@/services/access'
import { screenBlocked } from '@mh/core-ui/users/screens.js'
import { openSettings, showSettings } from '@/composables/settings'
import { SITE } from '@/site'

const routes = [
  { path: '/login', name: 'Login', component: () => import('@/pages/Login.vue'), meta: { public: true, bare: true } },
  { path: '/', redirect: SITE.home }, // landing page: OPEN_QUESTIONS A7
  { path: '/dashboard', name: 'Dashboard', component: () => import('@/pages/Dashboard.vue') },
  // design review page: every dashboard component in every state (Admin only, not in the sidebar; docs/DASHBOARD_SPEC.md)
  { path: '/pool', name: 'Pool', component: () => import('@/pages/Pool.vue') },
  { path: '/prospects', name: 'Prospects', component: () => import('@/pages/ClientList.vue'), props: { stage: 'Prospect' } },
  { path: '/leads', name: 'Leads', component: () => import('@/pages/ClientList.vue'), props: { stage: 'Lead' } },
  { path: '/investor-family', name: 'InvestorFamily', component: () => import('@/pages/ClientList.vue'), props: { stage: 'Registered' } }, // B2B: no family concept (P2a): "Registered BAs", route kept internally
  // broadcasts (docs/BROADCAST_V2.md): Lists · Requests · Sent, one list's people, one broadcast's report
  { path: '/broadcasts', name: 'Broadcasts', component: () => import('@/pages/Broadcasts.vue') },
  { path: '/broadcasts/list/:id', name: 'BroadcastList', component: () => import('@/pages/BroadcastList.vue'), props: true },
  { path: '/broadcasts/report/:id', name: 'BroadcastReport', component: () => import('@/pages/BroadcastReport.vue'), props: true },
  { path: '/record/:id', name: 'Record', component: () => import('@/pages/ClientRecord.vue'), props: true },
  { path: '/junk', name: 'Junk', component: () => import('@/pages/Junk.vue') },
  { path: '/notes', name: 'Notes', component: () => import('@/pages/Notes.vue') },
  { path: '/tasks', name: 'Tasks', component: () => import('@/pages/Tasks.vue') },
  // drill-down targets of the Dashboard (read-only lists, product owner 24 Nov 2026)
  { path: '/approvals', name: 'Approvals', component: () => import('@/pages/Approvals.vue') },
  { path: '/exceptions', name: 'Exceptions', component: () => import('@/pages/Exceptions.vue') },
  { path: '/events', name: 'Events', component: () => import('@/pages/Events.vue') },
  // bulk meets live in Events (product owner, 28 Dec 2026: bulk meets live in Events, Defaults included): the list is a view of the Events page, a meet has
  // its own page, and create / edit / duplicate are Admin's. The old /bulk-meets and /monthly-meets addresses still work.
  { path: '/events/bulk', name: 'BulkMeets', component: () => import('@/pages/Events.vue') },
  // V3 §8.1: the wizard is a full page (create, edit, duplicate)
  { path: '/events/bulk/new', name: 'BulkMeetNew', component: () => import('@/pages/BulkMeetEditor.vue'), props: { mode: 'create' } },
  { path: '/events/bulk/:meetId/edit', name: 'BulkMeetEdit', component: () => import('@/pages/BulkMeetEditor.vue'), props: (r) => ({ mode: 'edit', meetId: r.params.meetId }) },
  { path: '/events/bulk/:meetId/duplicate', name: 'BulkMeetDuplicate', component: () => import('@/pages/BulkMeetEditor.vue'), props: (r) => ({ mode: 'duplicate', meetId: r.params.meetId }) },
  { path: '/events/bulk/:meetId', name: 'BulkMeet', component: () => import('@/pages/BulkMeet.vue'), props: true },
  { path: '/:old(bulk-meets|monthly-meets)/:rest(.*)*', redirect: (to) => ({ path: ['/events/bulk', ...[].concat(to.params.rest || []).filter(Boolean)].join('/'), query: to.query }) },
  { path: '/calendar', name: 'Calendar', component: () => import('@/pages/Calendar.vue') },
  { path: '/call-logs', name: 'CallLogs', component: () => import('@/pages/CallLogs.vue') },
  { path: '/whatsapp-logs', name: 'WhatsAppLogs', component: () => import('@/pages/MessageLogs.vue'), props: { channel: 'wa' } },
  { path: '/documents', name: 'Documents', component: () => import('@mh/core-ui/content/DocumentsPage.vue') },
  { path: '/quiz', name: 'Quiz', component: () => import('@/pages/Quiz.vue') },
  // L&D (B2B_08): one page with two tabs, Tracks and Enrolments (/lnd opens the first one allowed)
  { path: '/lnd/library', redirect: (to) => ({ path: '/documents', query: to.query.item ? { doc: to.query.item } : {} }) }, // moved to the Document Repository (28 Dec 2026)
  { path: '/lnd/updates', redirect: '/broadcasts' }, // product updates are lists in Broadcasts (28 Dec 2026)
  { path: '/lnd/:section(tracks|enrolments)?', name: 'Lnd', component: () => import('@/pages/Lnd.vue'), props: true },
  { path: '/circulars', name: 'Circulars', component: () => import('@/pages/Circulars.vue') },
  { path: '/email-logs', name: 'EmailLogs', component: () => import('@/pages/MessageLogs.vue'), props: { channel: 'email' } },
  // Investor DMS addresses (/investors, /deals, /unassigned, /portfolio) don't exist here: they fall to the Invalid page (split prompt §6.1)
  // User Management (Admin only): full page
  { path: '/users', name: 'Users', component: () => import('@/pages/Users.vue') },
  { path: '/users/:id', name: 'User', component: () => import('@/pages/Users.vue'), props: true },
  // /settings/<page> opens the Settings modal (Frappe CRM style) over the current page; see the guard below.
  { path: '/settings/:page?', name: 'Settings', component: () => import('@/pages/Invalid.vue') },
  { path: '/:pathMatch(.*)*', name: 'Invalid', component: () => import('@/pages/Invalid.vue') },
]

const router = createRouter({ history: createWebHashHistory(), routes })

router.beforeEach((to, from) => {
  const db = useDb()
  if (to.meta.public) { showSettings.value = false; return true } // a fresh sign-in starts without the modal
  if (!db.me) return { name: 'Login', query: { next: to.fullPath } }
  if (db.me.disableLogin) { db.logout(); return { name: 'Login' } } // UM-006
  if (to.path === '/settings/users') return { path: '/users', query: to.query }
  // the landing page switched off for this person: open the first screen they have (SCR-003)
  if (to.path === SITE.home && screenBlocked(db.me, 'Unregistered', to.path)) { const first = NAV.find((n) => n.to && !n.admin && !n.noLnd && !n.lndOnly && canAccessPath(n.to)); if (first) return first.to }
  // notification links made before bulk meets moved: /events?view=bulk&meet=…&filter=… is that meet's People tab (product owner, 28 Dec 2026: bulk meets live in Events, Defaults included)
  if (to.path === '/events' && to.query.view === 'bulk') {
    const { view, meet, ...query } = to.query
    return meet ? { path: `/events/bulk/${meet}`, query: { ...query, tab: 'people' }, replace: true } : { path: '/events/bulk', query, replace: true }
  }
  if (to.path === '/settings/bulk-meets') return { path: '/events/bulk', query: { tab: 'defaults' }, replace: true }
  // create / edit / duplicate are Admin's: everyone else lands on the meet, or the list
  const editor = to.path.match(/^\/events\/bulk\/(?:new|([^/]+)\/(?:edit|duplicate))$/)
  if (editor && db.me.role !== 'Admin') return { path: editor[1] ? `/events/bulk/${editor[1]}` : '/events/bulk', replace: true }
  if (to.name !== 'Invalid' && !canAccessPath(to.path)) {
    // GEN-004: same message for forbidden and non-existent pages; URL is kept
    return { name: 'Invalid', params: { pathMatch: to.path.slice(1).split('/') }, replace: true }
  }
  if (to.name === 'Settings') {
    openSettings(to.path.split('/')[2] || 'profile', to.query)
    // stay where the user is; a direct link lands on the default page behind the modal
    return from.matched.length && !from.meta.public && from.name !== 'Invalid' ? false : { path: SITE.home, replace: true }
  }
  return true
})

// After a new build the page files get new names, so a tab opened before it can't load the page it is sent to and the click
// silently did nothing ("couldn't open meet", 28 Dec 2026). Reload once, straight into the page that was asked for.
const STALE = /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i
router.onError((err, to) => {
  if (!STALE.test(String(err?.message || err))) return
  if (sessionStorage.getItem('dms-stale-reload') === to.fullPath) return // reloaded once already: don't loop
  sessionStorage.setItem('dms-stale-reload', to.fullPath)
  window.location.hash = to.fullPath; window.location.reload()
})
router.afterEach(() => sessionStorage.removeItem('dms-stale-reload'))
window.addEventListener('vite:preloadError', (e) => { e.preventDefault(); window.location.reload() })
export default router
