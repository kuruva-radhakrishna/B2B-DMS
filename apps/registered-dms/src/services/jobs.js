// Background jobs of Investor DMS while a browser has it open (simulating the server-side workers):
// flow switches, the F1 inbox and acks, platform investments, F4 busy blocks and the daily jobs.
import { demoOffset } from './demoClock'
import { useDb } from '@/stores/db'
import { refreshSwitches } from './bridge'
import { processInbox, sendAcks, pullInvestments } from './inbox'
import { publishBusy } from './busy'
import { rerouteDeactivatedApprovers } from './approvals'
import { runClocks } from './lifecycle'
import { notify } from './notify'
import { syncCallState, releaseStaleLocks } from './calls'
import { eventLink, refreshMeets, pullMeetingData, publishDirectory, runBulkJobs, runLiveNudges } from './meetings'
import { runJobs as runBroadcastJobs } from './broadcasts'
import { runLndJobs } from './lnd'
import { runEventReminders } from '@mh/core-ui/meet/eventReminders.js'
import { refreshValues } from './portfolio'
import { runRenewalReminders } from './renewals'

const db = () => useDb()
const running = {}
function every(name, ms, fn, delay = 0) {
  const run = async () => {
    if (running[name] || !db().me) return
    running[name] = true
    try { await fn() } catch (e) { console.warn(`[job ${name}]`, e.message) } finally { running[name] = false }
  }
  setTimeout(() => { run(); setInterval(run, ms) }, delay)
}

/** "Run daily jobs" on the Data Boundary page, and once a day automatically: clocks (moves to Unassigned),
 *  and a forced F4 refresh. B2B: no family concept (P2a): the F2 family log is no longer sent. */
export async function runDailyJobs() {
  const moved = demoOffset.value ? [] : runClocks(true) // not while the demo clock is moved (Unassigned moves stay on real time)
  db().jobs.lastDailyRun = new Date().toDateString()
  const f4 = await publishBusy(true)
  return { moved, summary: `${moved.length} Registered BA(s) moved to Inactive BA Queue; busy blocks ${f4.off ? 'switched off' : f4.error ? 'not reachable' : 'published'}` }
}
async function dailyIfDue() { if (db().jobs?.lastDailyRun !== new Date().toDateString()) await runDailyJobs() }

/** N-04: the reminders chosen on events, to the person who made the event and its attendees (31 Dec 2026). */
export function sendEventReminders(at = Date.now()) {
  return runEventReminders({ events: db().events, users: db().users, now: at,
    send: (to, text, e) => notify(to, 'N-04', text, eventLink(e), null, { tab: 'Events', eventId: e.id, ...(e.meeting?.meetLink ? { action: { label: 'Join', url: e.meeting.meetLink } } : {}) }) })
}

export function startBackgroundJobs() {
  every('calls', 5000, () => { releaseStaleLocks(); syncCallState() }) // CALL-009 30-minute lock; CALL-004 call log after a reload
  every('switches', 15000, refreshSwitches)
  every('inbox', 10000, processInbox, 1500)
  every('acks', 5000, sendAcks, 3000)
  every('investments', 15000, pullInvestments, 3500)
  every('values', 60000, refreshValues, 2000) // AUM and net inflow from the platform feed (PFI-002)
  every('busy', 60000, publishBusy, 5000)
  every('meets', 60000, refreshMeets, 4000) // the company's bulk meets and settings: new, moved or cancelled (docs/MEETINGS_V3_REPORT.md)
  every('meetDirectory', 300000, publishDirectory, 6000) // this website's employees for "Who can invite" (no client data)
  every('bulkSchedule', 60000, runBulkJobs, 8000) // each meet's reminders and automatic client messages, then the counts (docs/MEETINGS_V3_REPORT.md)
  every('liveNudge', 60000, runLiveNudges, 10000) // a running meet: tell each IS who has not joined, 10 minutes in (9 Dec 2026)
  every('lnd', 5000, runLndJobs, 11000) // L&D: send the learning steps that are due (quiet hours 9 AM-8 PM), re-prompts, escalations, enrolments of people who left (B2B_08)
  every('broadcasts', 3000, runBroadcastJobs, 7000) // broadcasts: send what is due (in the send window), move message statuses, replies, waiting requests
  every('renewals', 3600000, () => runRenewalReminders(), 12000) // vehicle insurance / PUC: the IS is told 15 days before (docs/DATA_TAB.md)
  every('eventReminders', 30000, () => sendEventReminders(), 3000) // reminders chosen on events (N-04)
  every('meetPulls', 60000, pullMeetingData, 9000) // attendance and recordings after meetings; the missing-recording reminder (§6, §8)
  every('approvals', 5000, rerouteDeactivatedApprovers, 6000) // USR-009: requests waiting on a deactivated approver move on
  every('daily', 600000, dailyIfDue, 20000)
}
