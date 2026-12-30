// L&D module for the Prospect B2B website (B2B_08). The rules are in @mh/core-ui/lnd (one copy for both websites);
// this file connects them to this website's own data, access rules and stages.
// Tracks of this website are "Unregistered" tracks: Prospects and Leads only, never Pool records (LND-004).
import { useDb } from '@/stores/db'
import { createLnd } from '@mh/core-ui/lnd/service.js'
import { visibleUserIds, hasSwitch, registerOpenHook } from './access'
import { notify } from './notify'
import { RuleError, fullName, clientName } from './lifecycle'
import { COMPANY_SENDER } from './calls'
import { audienceHasSite } from '@mh/core-ui/meet/bulk.js'
import { SITE } from '@/site'

export const lnd = createLnd({
  db: () => useDb(), site: 'Unregistered', RuleError, fullName, clientName, notify, visibleUserIds, hasSwitch, sender: COMPANY_SENDER,
  clientById: (id) => useDb().clientById(id),
  /** 1-Many meets of this website, for a session step (29 Dec 2026) */
  meets: () => (useDb().meetCache || []).filter((m) => audienceHasSite(m.audience, SITE.key)),
  /** null when the record may be on an Unregistered track, else why not. */
  eligible: (c) => (!c ? 'Record not found.' : ['Prospect', 'Lead'].includes(c.stage) ? null : c.stage === 'Pool' ? 'Pool records cannot be enrolled.' : 'Not a Prospect or Lead.'),
  /** Why an enrolment must end as Moved (text continues "the record ..."), or null. */
  leftReason: (c) => (!c ? 'was removed' : ['Prospect', 'Lead'].includes(c.stage) ? null : c.stage === 'Registered' ? 'registered as BA' : c.stage === 'Pool' ? 'returned to the Pool' : c.stage === 'Junk' ? 'moved to Junk' : `is now ${c.stage}`),
})
// an L&D user may open (read-only) the record of a person on a track they run
registerOpenHook((c) => lnd.lndMayOpen(c))

export const runLndJobs = () => lnd.runJobs()
/** work.js calls this whenever a task changes status: a Learning help task resumes or pauses its enrolment. */
export const onLndTaskChange = (task) => { if (task?.lnd) lnd.onTaskChange(task) }
