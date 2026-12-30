// product owner 28 Dec 2026: recurring 1-Many meets (modelled on Zoom's recurring meeting). The one place for the rule's
// dates, its words and its checks: used by both websites, the meeting service (meet-sim) and the seed. Pure code, no data.
// A recurring meet is one meet PER DATE: all share seriesId; each has occurrence (1..n), recurrence and registration
// ('one' = a person is invited to one chosen date; 'all' = one registration covers every date).
// recurrence: { freq: 'daily'|'weekly'|'monthly', interval, weekdays: [0..6] (weekly), monthly: { mode: 'day'|'nth', day,
//   nth: 1|2|3|4|-1 (-1 = last), weekday }, end: { mode: 'by'|'after', date: 'YYYY-MM-DD', count } }

export const MAX_SESSIONS = 50 // Zoom's limit
export const FREQUENCIES = [{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: 'Monthly' }]
export const REPEAT_MAX = { daily: 15, weekly: 12, monthly: 3 }
export const REPEAT_UNIT = { daily: 'day', weekly: 'week', monthly: 'month' }
export const WEEKDAYS = [{ value: 1, label: 'Mon' }, { value: 2, label: 'Tue' }, { value: 3, label: 'Wed' }, { value: 4, label: 'Thu' }, { value: 5, label: 'Fri' }, { value: 6, label: 'Sat' }, { value: 0, label: 'Sun' }]
export const NTHS = [{ value: 1, label: 'First' }, { value: 2, label: 'Second' }, { value: 3, label: 'Third' }, { value: 4, label: 'Fourth' }, { value: -1, label: 'Last' }]
export const REGISTRATION_MODES = [{ value: 'one', label: 'For one session' }, { value: 'all', label: 'Once for all sessions' }]

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayWord = (t) => { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }
export const isoDate = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const endOfIso = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? new Date(`${s}T23:59:59`).getTime() : NaN)

export function defaultRecurrence(start) {
  const d = new Date(Number.isFinite(start) ? start : Date.now())
  return { freq: 'weekly', interval: 1, weekdays: [d.getDay()], monthly: { mode: 'day', day: d.getDate(), nth: Math.min(4, Math.ceil(d.getDate() / 7)), weekday: d.getDay() },
    end: { mode: 'after', count: 7, date: isoDate(d.getTime() + 42 * 86400000) } }
}

/** A rule with numbers as numbers and only the fields its frequency uses. */
export function cleanRecurrence(r) {
  const freq = ['daily', 'weekly', 'monthly'].includes(r?.freq) ? r.freq : 'weekly'
  const out = { freq, interval: Number(r?.interval) || 1 }
  if (freq === 'weekly') out.weekdays = [...new Set((r?.weekdays || []).map(Number))].filter((x) => x >= 0 && x <= 6).sort((a, b) => ((a || 7) - (b || 7)))
  if (freq === 'monthly') out.monthly = r?.monthly?.mode === 'nth' ? { mode: 'nth', nth: Number(r.monthly.nth), weekday: Number(r.monthly.weekday) } : { mode: 'day', day: Number(r?.monthly?.day) || 1 }
  out.end = r?.end?.mode === 'by' ? { mode: 'by', date: String(r.end.date || '') } : { mode: 'after', count: Number(r?.end?.count) || 0 }
  return out
}
export const sameRule = (a, b) => !!a && !!b && JSON.stringify(cleanRecurrence(a)) === JSON.stringify(cleanRecurrence(b))

/** The day of a month a monthly rule falls on. A day the month doesn't have (31) is that month's last day. */
function monthDay(year, month, m) {
  const last = new Date(year, month + 1, 0).getDate()
  if (m.mode !== 'nth') return Math.min(m.day, last)
  if (m.nth === -1) return last - ((new Date(year, month, last).getDay() - m.weekday + 7) % 7)
  return 1 + ((m.weekday - new Date(year, month, 1).getDay() + 7) % 7) + (m.nth - 1) * 7
}

/**
 * Every session's start: the dates of the rule from `start`'s day onwards, at `start`'s time of day. Never more than `cap`
 * (MAX_SESSIONS + 1, so that "too many" can be told).
 */
export function sessionDates(start, rec, cap = MAX_SESSIONS + 1) {
  if (!Number.isFinite(start)) return []
  const r = cleanRecurrence(rec)
  if (!(r.interval >= 1) || !Number.isInteger(r.interval)) return []
  const count = r.end.mode === 'after' ? Math.min(r.end.count, cap) : cap
  const until = r.end.mode === 'by' ? endOfIso(r.end.date) : Infinity
  if (!(count > 0) || Number.isNaN(until)) return []
  const s = new Date(start)
  const at = (y, m, d) => new Date(y, m, d, s.getHours(), s.getMinutes()).getTime()
  const out = []
  const add = (t) => { if (t >= start && t <= until && out.length < count) out.push(t); return t <= until && out.length < count }
  if (r.freq === 'daily') {
    for (let i = 0; i < 1000; i += 1) if (!add(at(s.getFullYear(), s.getMonth(), s.getDate() + i * r.interval))) break
  } else if (r.freq === 'weekly') {
    if (!r.weekdays.length) return []
    const monday = s.getDate() - ((s.getDay() + 6) % 7)
    for (let w = 0, go = true; go && w < 1000; w++) for (const wd of r.weekdays) if (go) go = add(at(s.getFullYear(), s.getMonth(), monday + w * r.interval * 7 + ((wd + 6) % 7)))
  } else {
    for (let i = 0; i < 400; i++) {
      const first = new Date(s.getFullYear(), s.getMonth() + i * r.interval, 1)
      if (!add(at(first.getFullYear(), first.getMonth(), monthDay(first.getFullYear(), first.getMonth(), r.monthly)))) break
    }
  }
  return out
}

/** Problems with a rule, as sentences (empty = fine). `start` is the first session's date and time. */
export function recurrenceProblems(start, rec) {
  const out = []
  if (!rec) return out
  const r = cleanRecurrence(rec)
  const max = REPEAT_MAX[r.freq]
  if (!Number.isInteger(r.interval) || r.interval < 1 || r.interval > max) out.push(`Repeat every must be 1 to ${max} ${REPEAT_UNIT[r.freq]}${max === 1 ? '' : 's'}.`)
  if (r.freq === 'weekly' && !r.weekdays.length) out.push('Tick at least one day of the week.')
  if (r.freq === 'monthly' && r.monthly.mode === 'day' && !(r.monthly.day >= 1 && r.monthly.day <= 31)) out.push('The day of the month must be 1 to 31.')
  if (r.freq === 'monthly' && r.monthly.mode === 'nth' && !(NTHS.some((n) => n.value === r.monthly.nth) && r.monthly.weekday >= 0 && r.monthly.weekday <= 6)) out.push('Choose which week and which day of the month.')
  if (r.end.mode === 'after' && !(Number.isInteger(r.end.count) && r.end.count >= 2 && r.end.count <= MAX_SESSIONS)) out.push(`Choose 2 to ${MAX_SESSIONS} sessions.`)
  if (r.end.mode === 'by' && Number.isNaN(endOfIso(r.end.date))) out.push('Choose the date the series ends by.')
  if (out.length || !Number.isFinite(start)) return out
  const dates = sessionDates(start, r)
  if (dates.length < 2) out.push('This gives fewer than 2 sessions. Choose a later end date.')
  else if (dates.length > MAX_SESSIONS) out.push(`This gives more than ${MAX_SESSIONS} sessions. Choose an earlier end date.`)
  return out
}

/** "Every week on Sat" / "Every 2 days" / "Every month on the last Fri". */
export function ruleText(rec) {
  const r = cleanRecurrence(rec)
  const every = r.interval === 1 ? `Every ${REPEAT_UNIT[r.freq]}` : `Every ${r.interval} ${REPEAT_UNIT[r.freq]}s`
  if (r.freq === 'weekly') return `${every} on ${r.weekdays.map((d) => WD[d]).join(', ')}`
  if (r.freq === 'monthly') return r.monthly.mode === 'nth' ? `${every} on the ${(NTHS.find((n) => n.value === r.monthly.nth)?.label || '').toLowerCase()} ${WD[r.monthly.weekday]}` : `${every} on day ${r.monthly.day}`
  return every
}
const summaryOf = (rec, dates) => (dates.length ? `${ruleText(rec)}, ${dates.length} session${dates.length === 1 ? '' : 's'}, until ${dayWord(dates[dates.length - 1])}` : ruleText(rec))
/** The live summary line of the editor: "Every week on Sat, 10 sessions, until 7 Mar 2027". */
export const recurrenceSummary = (start, rec) => summaryOf(rec, sessionDates(start, rec))

// ---------------------------------------------------------------- the sessions of a series
export const isSeries = (m) => !!m?.seriesId
/** Not started yet: what "upcoming" means for edit, cancel, move and registration. */
export const isUpcomingSession = (m, now = Date.now()) => !!m && m.status === 'scheduled' && m.start > now
/** Every session of this meet's series, by date (a single meet: just itself). */
export const seriesSessions = (meets, m) => (m?.seriesId ? meets.filter((x) => x.seriesId === m.seriesId).sort((a, b) => a.start - b.start) : m ? [m] : [])
/** "3 of 10": the session's place among the sessions that are not cancelled (itself always counted). */
export function seriesPosition(meets, m) {
  const list = seriesSessions(meets, m).filter((x) => x.status !== 'cancelled' || x.meetId === m.meetId)
  return { n: list.findIndex((x) => x.meetId === m.meetId) + 1, of: list.length }
}
/** The series line as it stands now (the dates the sessions really have). */
export function seriesSummary(meets, m) {
  const all = seriesSessions(meets, m); const live = all.filter((x) => x.status !== 'cancelled')
  const list = live.length ? live : all
  return m?.seriesId ? summaryOf(list[list.length - 1].recurrence || m.recurrence, list.map((x) => x.start)) : ''
}
/** A list of meets with the sessions of one series together: [{ key, meets }] in the order given. */
export function groupSessions(meets) {
  const out = new Map()
  for (const m of meets) { const key = m.seriesId || m.meetId; if (!out.has(key)) out.set(key, { key, meets: [] }); out.get(key).meets.push(m) }
  return [...out.values()]
}
