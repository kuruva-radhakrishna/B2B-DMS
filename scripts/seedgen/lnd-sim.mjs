// L&D inside the replay (shared by both generators). Uses the REAL L&D service of the website (src/services/lnd.js ->
// @mh/core-ui/lnd/service.js): enrol, the L&D job (sends each step as a WhatsApp template within quiet hours, re-prompts,
// escalates), the person's quick replies, test scores, session attendance, the Learning help tasks and product-update opt-ins.
//   The L&D Lead enrols a batch every few weeks (registered: New and Active BAs; unregistered: Leads).
//   The L&D job runs twice a working day; people answer some hours after a prompt; "Need help" creates the RM's task,
//   which the RM completes a day or two later (the enrolment resumes).
import { LND_PRODUCTS } from '../../packages/core-ui/src/lnd/rules.js'

import fs from 'node:fs'
import { lndRecords } from '../../services/content/seed.mjs'

const DAY = 86400000
/**
 * The replay has no Content Hub: hand the website's L&D service the same L&D content the hub seeds (28 Dec 2026), so
 * tracks find their documents, links and tests.
 */
async function loadContent(site, now) {
  const { library, quizzes } = await import('@mh/core-ui/content/hub.js')
  const c = lndRecords(now, (file) => fs.statSync(new URL(`../../services/content/seed-files/${file}`, import.meta.url)).size)
  const fit = (x) => !x.tags.length || x.tags.includes('Internal') || x.tags.includes(site)
  const docs = c.docs.filter(fit)
  library.value = { ...library.value, loaded: true, team: 'B2B', server: site, folders: [c.folder], docs: docs.filter((d) => !d.archivedAt), archived: docs.filter((d) => d.archivedAt) }
  quizzes.value = { ...quizzes.value, loaded: true, team: 'B2B', server: site, items: c.quizzes.filter(fit).map((q) => ({ ...q, attemptsAllowed: q.attempts, attempts: undefined })) }
}
const REPLIES = [['Yes, send next', 66], ['Need more time', 14], ['Need help', 8], ['(no answer)', 12]]
const OPEN = ['Active', 'Waiting for help', 'Paused']

export function makeLnd({ S, LND, W, M, setTime, pick, int, chance, weighted, siteKey, start: WINDOW_START, days, atTime, seedTracks, settingsOf }) {
  const site = siteKey === 'investor' ? 'Registered' : 'Unregistered'
  const stats = { enrolled: 0, replies: 0, help: 0, tasksDone: 0, scores: 0, sessions: 0, subscriptions: 0, optOuts: 0 }
  const answerAt = new Map() // enrolment id -> when the person answers the open prompt

  async function setup() {
    await loadContent(site, atTime(WINDOW_START, 9, 0))
    S.lndTracks = seedTracks(site, S.users)
    S.lndEnrolments = []; S.lndSubscriptions = []
    S.settings.lnd = settingsOf(S.settings.lnd); if (!S.settings.lnd.trackSeq) S.settings.lnd.trackSeq = 40
  }
  const published = () => S.lndTracks.filter((t) => t.status === 'Published')
  /** A batch enrolment by the L&D Lead (one action = at most the batch limit). */
  function enrolBatch(ds) {
    const tracks = published(); if (!tracks.length) return
    const lead = S.users.find((u) => u.role === 'LNDL' && u.active); if (!lead) return
    S.sessionUserId = lead.id; setTime(atTime(ds, 11, 0))
    for (const t of tracks) {
      let pool = S.clients.filter((c) => !LND.enrolBlock(t, c))
      if (site === 'Registered') pool = pool.filter((c) => c.invStatus === 'Prospect' || (c.invStatus === 'Active' && chance(0.08)))
      pool = pool.sort(() => Math.random() - 0.5).slice(0, int(18, 36))
      if (!pool.length) continue
      try { const r = LND.enrol(t.id, pool.map((c) => c.id)); stats.enrolled += (r?.enrolled || []).length } catch (e) { /* track not open for enrolment */ }
    }
  }
  /** The person's side: quick replies, test scores, session attendance - some hours after the prompt. */
  function people(now) {
    for (const en of S.lndEnrolments) {
      if (!OPEN.includes(en.status) || en.status !== 'Active') continue
      const i = en.steps.findIndex((s) => ['Sent', 'Opened', 'Awaiting reply', 'More time asked', 'Awaiting score'].includes(s.status))
      if (i < 0) continue
      const step = en.steps[i]
      const due = answerAt.get(en.id + ':' + i) ?? ((step.sentAt || now) + int(2, 30) * 3600000)
      answerAt.set(en.id + ':' + i, due)
      if (due > now) continue
      const def = LND.stepDef(en, i)
      try {
        if (def && ['Quiz', 'Mock Test'].includes(def.kind)) { if (chance(0.85)) { LND.recordScore(en.id, int(38, 96)); stats.scores++ } }
        // a test on another website: the person taps Done, then replies with the score (29 Dec 2026)
        else if (def?.kind === 'External Test') {
          if (step.status === 'Awaiting score') { if (chance(0.9)) { LND.receiveReply(en.id, String(int(40, 95))); stats.scores++ } else answerAt.set(en.id + ':' + i, now + 3 * DAY) }
          else if (chance(0.8)) { LND.receiveReply(en.id, 'Done'); stats.replies++; answerAt.set(en.id + ':' + i, now + int(1, 6) * 3600000); continue }
        }
        else if (def?.kind === '1-Many Session') { LND.recordAttendance(en.id, chance(0.6)); stats.sessions++ }
        else {
          const reply = weighted(REPLIES)
          if (reply !== '(no answer)') { LND.receiveReply(en.id, reply); stats.replies++; if (reply === 'Need help') stats.help++ }
          else answerAt.set(en.id + ':' + i, now + 3 * DAY) // silent for now: the job re-prompts / escalates
        }
      } catch (e) { /* the step changed in the meantime */ }
      answerAt.delete(en.id + ':' + i)
      if (chance(0.01)) { const c = S.clientById(en.clientId); const key = en.memberKey || c?.members?.[0]?.key; try { LND.optOut(en.clientId, key, 'WhatsApp reply'); stats.optOuts++ } catch (e) { /* already */ } }
    }
  }
  /** RMs complete their Learning help tasks a day or two after they appear (the enrolment resumes). */
  function helpTasks(now) {
    for (const t of S.tasks.filter((x) => x.lnd && ['To-Do', 'In Progress'].includes(x.status) && now - x.createdAt > int(4, 20) * 3600000)) {
      S.sessionUserId = t.assignedTo
      try { W.updateTask(t, { status: 'Completed', remark: pick(['Called and walked them through the step.', 'Explained the portal screen; they will continue.', 'Shared the material again on the call.']) }); stats.tasksDone++ } catch (e) { /* not allowed */ }
    }
  }
  /** One working day of L&D: enrol batches on planned days, run the job twice, people answer, RMs close help tasks. */
  function day(d, ds, cap) {
    if ([8, 30, 52, 74].includes(d)) enrolBatch(ds)
    for (const [h, m] of [[10, 5], [15, 5]]) {
      const t = Math.min(atTime(ds, h, m), cap); setTime(t); S.sessionUserId = null
      people(t)
      try { LND.runJobs() } catch (e) { /* a job error must not stop the replay */ }
      helpTasks(t)
    }
  }
  /** On a good call with a registered BA the RM sometimes records a product-update opt-in (source: Call). */
  function maybeSubscribe(c, callId, positive) {
    if (!positive || !chance(0.05) || site !== 'Registered') return
    try { LND.subscribe(c.id, pick(LND_PRODUCTS), { source: 'Call', callId }); stats.subscriptions++ } catch (e) { /* not allowed / already */ }
  }
  return { setup, day, maybeSubscribe, stats }
}
