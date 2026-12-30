// B2B dashboard cards shared by both websites (B2B_10 §4.9, §4.11, §5): learning (L&D), onboarding checklist, and the
// L&D view. Pure builders: each website passes its own plain store (`s`) and its drill-down openers; every figure is
// counted from the records here (nothing typed, GEN-017) and opens exactly its records. No BA end-client detail and no
// commission appears (GEN-020): totals and counts only. The (i) texts are kept in B2B_INFO, in one place.
import * as R from './rules.js'
import { OPEN_STATUSES, trackDays } from '../lnd/rules.js'
import { productListId } from '../broadcast/rules.js' // the product update lists in Broadcasts (28 Dec 2026)

const { DAY, inP, fig, pct } = R
const ids = (l) => l.map((x) => x.id)
const uniq = (l) => [...new Set(l)]
const dEnr = (l, t) => R.drill('/lnd/enrolments', 'Enrolments', l, t)
const dTasks = (l, t) => R.drill('/tasks', 'Tasks', l, t)
const OPEN_TASK = ['To-Do', 'In Progress']

export const B2B_INFO = {
  learningNow: 'People of the BAs in view who are on a learning track right now: Active, Waiting for help or Paused. Click a number to open the enrolments.',
  enrolments: 'Enrolments started, completed or ended in this period, with the share completed and the middle number of days it took.',
  completion: 'Of the enrolments whose track would have finished in this period if every step was completed on the day it was sent, the share that were completed.',
  help: 'Learning help tasks made when a person replies "Need help" or does not answer a prompt: created in the period, and what happened to them.',
  tests: 'Test attempts in the period, passed or not passed, and the pass rate by track.',
  byTrack: 'Enrolments completed in this period, by track.',
  subscriptions: 'People who now receive product updates, by product (Subscribed). Click to open the product\u2019s list in Broadcasts.',
  onboarding: 'Registered BAs held now by their onboarding checklist: 1-1 Intro and Portal Training. The checklist is information only; it does not change a BA\'s status.',
  onboardingDone: 'Checklist items set to Done in this period, by item and by who ran it (RM or L&D).',
  registrations: 'Registered BAs created from this website in the period: people whose registration was accepted by Registered B2B, by the converting RM.',
  handovers: 'Registration handovers sent in the period, by state: Accepted, Pending, Failed, Reverted.',
  nearQueue: 'BAs close to the Inactive BA Queue: New BAs with 7 days or fewer of their 90, and Inactive BAs with 7 days or fewer to month 12.',
  netInflow: 'Net inflow since 1 April from the platform feed, totals of the BAs held in view. Totals only; no client details.',
  ldEnrolments: 'Enrolments on the tracks of this L&D view: started, completed and ended in the period, and active now.',
}

// ---------------------------------------------------------------- learning (enrolments, completion, help requests)
/**
 * @param {object} o
 *  s        the website's plain store (lndEnrolments, lndTracks, lndSubscriptions, tasks, users, clientById)
 *  p, prev  the period and the one before it
 *  users    user ids in the dashboard scope
 *  all      true when every enrolment is in view (Admin, "Everyone"; L&D Lead)
 *  me       the signed-in user (role LND = trainer: own tracks only)
 *  key, title, sub, badge  section frame
 *  ld       true for the L&D view (frames the cards by track, not by BA owner)
 */
export function learningSection({ s, p, prev, users, all = false, me = null, key = 'learning', title = 'Learning', sub = 'Learning tracks of the BAs in view', icon = 'lucide-graduation-cap', ld = false }) {
  const set = new Set(users); const now = Date.now()
  const trackOf = (en) => (s.lndTracks || []).find((t) => t.id === en.trackId)
  const stepsOf = (en) => { const t = trackOf(en); return (t?.versions?.find((v) => v.v === en.trackVersion) || {}).steps || t?.steps || [] }
  const ownerOf = (en) => s.clientById(en.clientId)?.assignedTo
  const mineTrack = (en) => { const t = trackOf(en); return me?.role === 'LND' ? t?.owner === me.id || en.enrolledBy === me.id : true }
  const inScope = (en) => (ld ? (all || me?.role === 'LNDL' || mineTrack(en)) : all || set.has(ownerOf(en)))
  const en = (s.lndEnrolments || []).filter(inScope)
  const open = en.filter((e) => OPEN_STATUSES.includes(e.status))
  const by = (st, l = en) => l.filter((e) => e.status === st)
  const tName = (id) => (s.lndTracks || []).find((t) => t.id === id)?.title || 'Track'
  const cards = []

  // Learning now (Now)
  cards.push({ key: 'learningNow', title: 'Learning now', badge: 'Now', kind: 'figures', info: B2B_INFO.learningNow, items: [
    fig('On a track now', ids(open), dEnr, { key: 'open', drillLabel: 'Learning now', icon: 'lucide-graduation-cap' }),
    fig('Active', ids(by('Active')), dEnr, { key: 'active', drillLabel: 'Learning: Active' }),
    fig('Waiting for help', ids(by('Waiting for help')), dEnr, { key: 'help', drillLabel: 'Learning: Waiting for help', tone: by('Waiting for help').length ? 'amber' : null }),
    fig('Paused', ids(by('Paused')), dEnr, { key: 'paused', drillLabel: 'Learning: Paused' }),
  ] })

  // Enrolments in the period
  const enrolled = en.filter((e) => inP(e.enrolledAt, p)); const enrolledPrev = en.filter((e) => inP(e.enrolledAt, prev))
  const done = en.filter((e) => e.status === 'Completed' && inP(e.completedAt, p))
  const donePrev = en.filter((e) => e.status === 'Completed' && inP(e.completedAt, prev))
  const stopped = en.filter((e) => ['Ended', 'Opted out', 'Moved'].includes(e.status) && inP(e.endedAt, p))
  const days = done.map((e) => (e.completedAt - e.enrolledAt) / DAY).sort((a, b) => a - b)
  const median = days.length ? Math.round((days.length % 2 ? days[(days.length - 1) / 2] : (days[days.length / 2 - 1] + days[days.length / 2]) / 2) * 10) / 10 : null
  // completion rate: enrolments whose planned finish (enrolled + days of every step) fell in the period; share completed
  const planned = en.filter((e) => inP(e.enrolledAt + trackDays(stepsOf(e)) * DAY, p) && !['Opted out', 'Moved'].includes(e.status) && e.enrolledAt + trackDays(stepsOf(e)) * DAY <= now)
  const plannedDone = planned.filter((e) => e.status === 'Completed')
  const rate = pct(plannedDone.length, planned.length)
  cards.push({ key: 'learningEnrol', title: 'Enrolments', kind: 'figures', info: B2B_INFO.enrolments, items: [
    fig('Enrolled', ids(enrolled), dEnr, { key: 'enrolled', drillLabel: 'Enrolled in the period', prev: enrolledPrev.length, delta: R.change(enrolled.length, enrolledPrev.length) }),
    fig('Completed', ids(done), dEnr, { key: 'completed', drillLabel: 'Completed in the period', prev: donePrev.length, delta: R.change(done.length, donePrev.length) }),
    fig('Ended, opted out or moved', ids(stopped), dEnr, { key: 'stopped', drillLabel: 'Ended in the period' }),
    { key: 'median', label: 'Median days to complete', value: median == null ? null : `${median} days`, fmt: 'text', listCount: done.length, drill: done.length ? dEnr(ids(done), 'Completed in the period') : null },
  ] })
  cards.push({ key: 'learningRate', title: 'Completion rate', kind: 'figures', info: B2B_INFO.completion, items: [
    { key: 'rate', label: 'Completed on plan', value: rate, fmt: 'pct', sub: planned.length ? `${plannedDone.length} of ${planned.length} enrolments` : 'No track was due to finish in this period', listCount: planned.length, drill: planned.length ? dEnr(ids(planned), 'Due to finish in the period') : null },
  ] })

  // Completed by track
  const tracks = uniq(done.map((e) => e.trackId))
  cards.push({ key: 'learningByTrack', title: 'Completed by track', kind: 'bars', info: B2B_INFO.byTrack, empty: 'No enrolment was completed in this period.',
    items: tracks.map((id) => { const l = done.filter((e) => e.trackId === id); return { key: id, ...fig(tName(id), ids(l), dEnr, { drillLabel: `Completed: ${tName(id)}` }) } }).sort((a, b) => b.value - a.value) })

  // Help requests (system tasks made by tracks)
  const helps = (s.tasks || []).filter((t) => t.lnd && (all || set.has(t.assignedTo)) && (!ld || all || me?.role === 'LNDL' || t.trackOwner === me?.id))
  const hIn = helps.filter((t) => inP(t.createdAt, p))
  const hOpen = helps.filter((t) => OPEN_TASK.includes(t.status))
  cards.push({ key: 'learningHelp', title: 'Help requests', kind: 'figures', info: B2B_INFO.help, items: [
    fig('Created', ids(hIn), dTasks, { key: 'created', drillLabel: 'Learning help tasks created' }),
    fig('Open now', ids(hOpen), dTasks, { key: 'open', drillLabel: 'Learning help tasks open', tone: hOpen.length ? 'amber' : null, badge: 'Now' }),
    fig('Completed', ids(hIn.filter((t) => t.status === 'Completed')), dTasks, { key: 'completed', drillLabel: 'Learning help tasks completed' }),
    fig('Rejected or expired', ids(hIn.filter((t) => ['Rejected', 'Expired'].includes(t.status))), dTasks, { key: 'closed', drillLabel: 'Learning help tasks rejected or expired' }),
  ] })

  // Test results: attempts in the period
  const attempts = []
  for (const e of en) for (const st of e.steps || []) for (const a of st.attempts || []) if (inP(a.at, p)) attempts.push({ e, passed: !!a.passed })
  const passed = attempts.filter((a) => a.passed); const failed = attempts.filter((a) => !a.passed)
  const eIds = (l) => uniq(l.map((a) => a.e.id))
  cards.push({ key: 'learningTests', title: 'Test results', kind: 'figures', info: B2B_INFO.tests, items: [
    fig('Passed', eIds(passed), dEnr, { key: 'passed', value: passed.length, drillLabel: 'Test attempts passed' }),
    fig('Not passed', eIds(failed), dEnr, { key: 'failed', value: failed.length, drillLabel: 'Test attempts not passed' }),
    { key: 'pass', label: 'Pass rate', value: pct(passed.length, attempts.length), fmt: 'pct', sub: attempts.length ? `${passed.length} of ${attempts.length} attempts` : 'No test attempt in this period' },
  ] })
  const testTracks = uniq(attempts.map((a) => a.e.trackId))
  cards.push({ key: 'learningTestTracks', title: 'Test pass rate by track', kind: 'bars', info: B2B_INFO.tests, empty: 'No test attempt in this period.',
    items: testTracks.map((id) => { const l = attempts.filter((a) => a.e.trackId === id); const ok = l.filter((a) => a.passed).length
      return { key: id, ...fig(tName(id), eIds(l), dEnr, { value: pct(ok, l.length) ?? 0, fmt: 'pct', listCount: eIds(l).length, drillLabel: `Tests: ${tName(id)}` }), note: `${ok} of ${l.length}` } }) })

  // Product-update opt-ins now, by product (people of the BAs in view)
  const subs = (s.lndSubscriptions || []).filter((x) => x.status === 'Subscribed' && (all || set.has(s.clientById(x.clientId)?.assignedTo)))
  const products = uniq(subs.map((x) => x.product))
  cards.push({ key: 'learningSubs', title: 'Product updates', badge: 'Now', kind: 'bars', info: B2B_INFO.subscriptions, empty: 'Nobody is subscribed to product updates.',
    items: products.map((pr) => { const l = subs.filter((x) => x.product === pr); return { key: pr, label: pr, value: l.length, listCount: l.length, drill: [{ label: 'Product updates', count: l.length, to: { path: `/broadcasts/list/${productListId(pr)}`, query: { from: `Product updates: ${pr}` } } }] } }).sort((a, b) => b.value - a.value) })

  return { key, title, icon, sub, badge: ld ? 'L&D' : undefined, cards }
}

// ---------------------------------------------------------------- onboarding checklist (registered website)
/** @param book BAs held in view (client objects), @param dClients opens a list of BAs, @param p the period */
export function onboardingSection(book, p, dClients) {
  const st = (c, k) => c.onboarding?.[k]?.state === 'Done'
  const both = book.filter((c) => st(c, 'intro') && st(c, 'portal')); const none = book.filter((c) => !st(c, 'intro') && !st(c, 'portal'))
  const introOnly = book.filter((c) => st(c, 'intro') && !st(c, 'portal')); const portalOnly = book.filter((c) => !st(c, 'intro') && st(c, 'portal'))
  const newNone = none.filter((c) => c.invStatus === 'Prospect')
  const items = []
  for (const [k, label] of [['intro', '1-1 Intro'], ['portal', 'Portal Training']]) {
    for (const who of ['RM', 'L&D']) {
      const l = book.filter((c) => st(c, k) && c.onboarding[k].ranBy === who && inP(c.onboarding[k].at, p))
      if (l.length) items.push({ key: `${k}-${who}`, ...fig(`${label} · run by ${who}`, ids(l), dClients, { drillLabel: `${label} done (${who})` }) })
    }
  }
  return { key: 'onboarding', title: 'Onboarding', icon: 'lucide-clipboard-check', sub: 'Checklist of the Registered BAs in view', cards: [
    { key: 'onboardingNow', title: 'Onboarding checklist', badge: 'Now', kind: 'figures', info: B2B_INFO.onboarding, items: [
      fig('Both items done', ids(both), dClients, { key: 'both', drillLabel: 'Onboarding: both done' }),
      fig('1-1 Intro only', ids(introOnly), dClients, { key: 'intro', drillLabel: 'Onboarding: 1-1 Intro only' }),
      fig('Portal Training only', ids(portalOnly), dClients, { key: 'portal', drillLabel: 'Onboarding: Portal Training only' }),
      fig('Neither done', ids(none), dClients, { key: 'none', drillLabel: 'Onboarding: neither done' }),
      fig('New BAs with neither', ids(newNone), dClients, { key: 'newNone', drillLabel: 'New BAs with neither', tone: newNone.length ? 'amber' : null }),
    ] },
    { key: 'onboardingDone', title: 'Checklist completed', kind: 'bars', info: B2B_INFO.onboardingDone, empty: 'No checklist item was set to Done in this period.', items },
  ] }
}

// ---------------------------------------------------------------- registrations from the unregistered side
/**
 * @param o s plain store, p, prev, users, all, dClients (opens BAs, Registered markers), dHandover opens a record list
 * "Registered BAs" are the read-only Registered markers (stage 'Registered') of this website; handovers by state.
 */
export function registrationsSection({ s, p, prev, users, all = false, dClients }) {
  const set = new Set(users)
  const mine = (id) => all || set.has(id)
  const reg = (s.clients || []).filter((c) => c.stage === 'Registered' && c.registeredAt && mine(c.registeredBy))
  const inPer = reg.filter((c) => inP(c.registeredAt, p)); const inPrev = reg.filter((c) => inP(c.registeredAt, prev))
  const hs = (s.handovers || []).filter((h) => mine(h.advisorId) && inP(h.createdAt, p))
  const state = (st) => hs.filter((h) => h.status === st)
  const hOpen = (l, t) => dClients(l.map((h) => h.clientId), t)
  return { key: 'registrations', title: 'Registrations', icon: 'lucide-user-check', sub: 'People registered as BAs from this website', cards: [
    { key: 'regNow', title: 'Registered as BA', kind: 'figures', info: B2B_INFO.registrations, items: [
      fig('Registered in the period', ids(inPer), dClients, { key: 'period', drillLabel: 'Registered as BA', prev: inPrev.length, delta: R.change(inPer.length, inPrev.length) }),
      fig('All Registered BAs from here', ids(reg), dClients, { key: 'all', drillLabel: 'Registered BAs', badge: 'Now' }),
    ] },
    { key: 'regHandovers', title: 'Registration handovers', kind: 'figures', info: B2B_INFO.handovers, items: [
      fig('Accepted', state('Delivered').map((h) => h.id), (l, t) => hOpen(state('Delivered'), t), { key: 'ok', drillLabel: 'Handovers accepted' }),
      fig('Pending', state('Pending').map((h) => h.id), (l, t) => hOpen(state('Pending'), t), { key: 'pending', drillLabel: 'Handovers pending' }),
      fig('Failed', state('Failed').map((h) => h.id), (l, t) => hOpen(state('Failed'), t), { key: 'failed', drillLabel: 'Handovers failed', tone: state('Failed').length ? 'amber' : null }),
      fig('Reverted', state('Reverted').map((h) => h.id), (l, t) => hOpen(state('Reverted'), t), { key: 'reverted', drillLabel: 'Handovers reverted' }),
    ] },
  ] }
}
