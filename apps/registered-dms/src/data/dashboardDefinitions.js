// Investor DMS dashboard: the (i) text of every card, in one place (version 3, 27 Nov 2026).
// Kept short and plain on purpose (product owner): what the card is for, in one line.
import { LIMITS } from './masters'

export const DEF = {
  trend: 'How this number moved over the period. Click a bar to see its records.',
  today: 'What needs your attention today. Click a row to open the records.',
  dealOutcomes: 'Deals whose meeting fell in this period, and how they ended. Closed = marked Completed, with its final amount.',
  pipelineAhead: 'Deals planned from today on, by when the meeting is. Planned amounts are not certain.',
  dealProducts: 'The planned amount of the deals in this period, by product.',
  status: 'Registered BAs held now: Active, Inactive, or New BA (not transacted yet).',
  bands: 'Registered BAs held now, by the size of their AUM.',
  atRisk: 'Registered BAs who may slip: turning Inactive soon, New BAs running out of time, not called for 60 days.',
  heat: 'Every weekday and hour of the period: the darker the cell, the more calls were picked up. Grey cells had too few calls to judge. A cell opens its calls.',
  gauge: 'Connected calls out of all calls, against the 75% at which the connect rate turns green.',
  byHour: 'Calls at each hour of the day: the dark part of each bar is connected calls.',
  talkBins: 'Connected calls by how long the talk lasted: under 1 minute, 1–2, 2–3, 3–5, and 5 minutes or more. A call of exactly 1 minute counts in 1–2 minutes. Not-connected calls are left out. Click a bar to open those calls.',
  outcomes: 'How calls ended, most common first. Click a bar to see those calls.',
  effort: 'Calls a day against a result, for each RM or each team. The dashed lines are the company medians; they split people into Star, Hard worker, Smart worker and Needs attention.',
  people: 'Each person’s book, calls and deals in this period, by team. Click a name to see their dashboard.',
  compare: 'The teams or people chosen in the picker, day by day and against the Money Honey average.',
  // Admin operations
  unassigned: `Inactive BA Queue now: by reason (New BA with no first transaction in ${LIMITS.PROSPECT_INVESTOR_DAYS} days, or Inactive BA after ${LIMITS.INACTIVE_TO_UNASSIGNED_MONTHS} months) and by days waiting: 0–7, 8–30, 31–90, over 90.`,
}
