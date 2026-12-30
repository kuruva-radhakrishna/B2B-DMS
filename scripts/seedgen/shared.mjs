// Facts both generators (unregistered and registered) must agree on. One RM works on BOTH servers (shared user
// directory, BRG-010), so the team, and the times of day an RM spends on registered BAs, are defined once here.

import { syntheticPan, defaultTeamOf, isoDay } from '../../packages/core-ui/src/users/rules.js'

// [id, name, MHF id, role, reportsTo, extra]. Role 'IS' is the internal value for an RM (shown as "RM").
export const TEAM = [
  ['u_admin', 'James Wilson', 'MHF500001', 'Admin', null],
  ['u_pres', 'Robert Brown', 'MHF500002', 'President', 'u_admin'],
  ['u_vp', 'Emma Clark', 'MHF500003', 'VP', 'u_pres'],
  ['u_tl1', 'David Miller', 'MHF500004', 'TL', 'u_vp'],
  ['u_tl2', 'Sarah Lee', 'MHF500005', 'TL', 'u_vp'],
  ['u_tl3', 'Priya Nambiar', 'MHF500006', 'TL', 'u_vp'],
  ['u_is1', 'John Smith', 'MHF500007', 'IS', 'u_tl1'],
  ['u_is2', 'Emily Davis', 'MHF500011', 'IS', 'u_tl1'],
  ['u_is3', 'Mark Taylor', 'MHF500077', 'IS', 'u_tl1'],
  ['u_is7', 'Rahul Deshmukh', 'MHF500112', 'IS', 'u_tl1'],
  ['u_is8', 'Neha Kulkarni', 'MHF500118', 'IS', 'u_tl1'],
  ['u_is4', 'Tom Harris', 'MHF500031', 'IS', 'u_tl2'],
  ['u_is5', 'Anna White', 'MHF500051', 'IS', 'u_tl2'],
  ['u_is6', 'Kevin Moore', 'MHF500090', 'IS', 'u_tl2', { active: false }],
  ['u_is9', 'Sanjay Pillai', 'MHF500124', 'IS', 'u_tl2'],
  ['u_is10', 'Farah Sheikh', 'MHF500131', 'IS', 'u_tl2'],
  ['u_is11', 'Arvind Menon', 'MHF500140', 'IS', 'u_tl3'],
  ['u_is12', 'Kavita Rao', 'MHF500146', 'IS', 'u_tl3'],
  // L&D (B2B_08): one Lead reporting to Admin, two Trainers; never approvers, never call records
  ['u_lndl', 'Meera Iyer', 'MHF500150', 'LNDL', 'u_admin'],
  ['u_lnd1', 'Arjun Sinha', 'MHF500151', 'LND', 'u_lndl'],
  ['u_lnd2', 'Pooja Bhatt', 'MHF500152', 'LND', 'u_lndl'],
  // People who left before the period (product owner, 28 Dec 2026): Inactive, their books long since moved to others by
  // RM Mapping, so they hold nothing and never call. Kept at the END so everyone above keeps the same generated values.
  ['u_tl4', 'Vikram Joshi', 'MHF500160', 'TL', 'u_vp', { active: false }],
  ['u_is13', 'Ritu Malhotra', 'MHF500161', 'IS', 'u_tl1', { active: false }],
  ['u_is14', 'Imran Qureshi', 'MHF500162', 'IS', 'u_tl2', { active: false }],
  ['u_is15', 'Sneha Iyer', 'MHF500163', 'IS', 'u_tl3', { active: false }],
  ['u_lnd3', 'Nitin Kamath', 'MHF500164', 'LND', 'u_lndl', { active: false }],
]

// Date of Exit of each person who left. u_is6 (Kevin Moore) is the one whose book the replay itself moves on day 3 of the
// window, so his date follows the window.
const EXIT_DATES = { u_tl4: '2026-05-29', u_is13: '2026-06-30', u_is15: '2026-07-31', u_is14: '2026-08-14', u_lnd3: '2026-09-04' }
/** The fields deactivation leaves on a person ({} for someone who has not left). */
export function leaverFields(id, windowStart) {
  const dateOfExit = id === 'u_is6' ? isoDay(windowStart + 3 * 86400000) : EXIT_DATES[id]
  return dateOfExit ? { active: false, disableLogin: true, dateOfExit, deactivatedAt: new Date(`${dateOfExit}T18:00:00`).getTime(), deactivationReason: 'Left the company' } : {}
}
/** Left before the period began: no opening book (u_is6 still has one, moved during the period). */
export const LEFT_EARLIER = new Set(Object.keys(EXIT_DATES))

// Team (`teamOf` = the leader's user id, product owner, 28 Dec 2026: the team the dashboards group the person under) and a
// fictional work mobile per user (the Users form requires both). No branch: switched off, see BRANCHES_ON in users/rules.js.
const person = (id) => { const t = TEAM.find((x) => x[0] === id); return t ? { id: t[0], role: t[3], reportsTo: t[4] } : null }
export function userExtras(id, role, reportsTo) {
  const teamOf = defaultTeamOf(person, { id, role, reportsTo })
  const i = TEAM.findIndex((t) => t[0] === id)
  const userId = TEAM[i][2].replace(/\D/g, '') // User ID, PAN and login settings, as the app's normaliser fills them
  return { teamOf, mobile: '9000000' + String(i + 1).padStart(3, '0'), userId, pan: syntheticPan(userId), disableLogin: false, ipCheck: false, ipAddresses: [], screensOff: [] }
}

// Book Codes (shown as "Data Code" until Phase 3 renames it): each RM's own code, and a few who also hold a second one.
export const BOOK_CODES = {
  u_is1: ['INS500001', 'INS500010'], u_is2: ['INS500038'], u_is3: ['INS500077'], u_is4: ['INS500031'], u_is5: ['INS500051', 'INS500022'],
  u_is6: [], u_is7: ['INS500112'], u_is8: ['INS500118'], u_is9: ['INS500124'], u_is10: ['INS500131', 'INS500133'], u_is11: ['INS500140'], u_is12: ['INS500146'],
}

// An RM's day has two fixed blocks for calls to registered BAs (follow-ups and servicing). The unregistered replay
// treats them as breaks, so one person is never on two calls at once across the two servers (checked by qa/seed-cross.mjs).
export const BA_BLOCKS = [[11, 30, 12, 30], [16, 30, 17, 30]] // [startH, startM, endH, endM]
export const inBaBlock = (dayStart, t) => BA_BLOCKS.some(([a, b, c, d]) => t >= dayStart + (a * 60 + b) * 60000 && t < dayStart + (c * 60 + d) * 60000)
export const baBlockEnd = (dayStart, t) => { const b = BA_BLOCKS.find(([a1, b1, c, d]) => t >= dayStart + (a1 * 60 + b1) * 60000 && t < dayStart + (c * 60 + d) * 60000); return b ? dayStart + (b[2] * 60 + b[3]) * 60000 : t }

// ---------------------------------------------------------------- one calendar for both generators
// Everything below is a pure function of (person, date), so the two generators (separate processes) agree on who
// worked on which day without sharing state.
const h32 = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) } return (h >>> 0) / 4294967296 }
const iso = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// Office holidays (demo calendar, Maharashtra-style list; Sundays are always off). Dates outside the window are ignored.
export const HOLIDAYS = {
  '2026-08-15': 'Independence Day', '2026-08-27': 'Ganesh Chaturthi', '2026-10-02': 'Gandhi Jayanti', '2026-10-20': 'Dussehra',
  '2026-11-09': 'Diwali (Lakshmi Puja)', '2026-11-10': 'Diwali (Balipratipada)', '2026-11-24': 'Guru Nanak Jayanti', '2026-12-25': 'Christmas',
}
export const holidayName = (dayStart) => HOLIDAYS[iso(dayStart)] || null
/** The few days after Diwali are slow (many BAs and clients travel): a volume factor for the date. */
export const seasonFactor = (dayStart) => { const k = iso(dayStart); return k >= '2026-11-11' && k <= '2026-11-14' ? 0.75 : k >= '2026-12-21' ? 0.9 : 1 }

// ---------------------------------------------------------------- 1-Many meets (B2C bulk-meet design; each server its own audience)
// day = days after the window start (negative = before it; > windowDays = still upcoming). Moved off Sundays and holidays.
export const MEET_PLAN = {
  prospect: [ // unregistered server: activation webinars for Prospects / Leads
    { key: 'U1', type: 'Monthly', day: 16, hour: 17, min: 0, duration: 60, topic: 'Become a Money Honey partner: platform walkthrough', agenda: 'How the platform works, products you can offer, how registration and payouts work, Q&A.', speakers: 'Neha Kulkarni (Activation)' },
    { key: 'U2', type: 'Monthly', day: 44, hour: 17, min: 0, duration: 60, topic: 'Partner Activation Webinar: products and support', agenda: 'Product list, service desk, onboarding steps after registration.', speakers: 'Rahul Deshmukh (Activation)' },
    // product owner 28 Dec 2026: recurring 1-Many meets - a 3-day series where one registration covers every day
    { key: 'UO', type: 'Special', day: 61, hour: 11, min: 0, duration: 90, topic: 'Become a BA: 3-day orientation', agenda: 'Day 1 the platform, day 2 the products, day 3 registration and payouts.', speakers: 'Neha Kulkarni (Activation)',
      registration: 'all', recurrence: { freq: 'daily', interval: 1, end: { mode: 'after', count: 3 } } },
    { key: 'U3', type: 'Special', day: 67, hour: 17, min: 30, duration: 75, topic: 'Year-end opportunities for distributors', agenda: 'Tax-saving season, FD and bond ladders, what clients ask in Q4.', speakers: 'Emma Clark (VP)' },
    { key: 'U4', type: 'Monthly', day: 98, hour: 17, min: 0, duration: 60, topic: 'Become a Money Honey partner: January session', agenda: 'Platform walkthrough and registration help.', speakers: 'Neha Kulkarni (Activation)' },
  ],
  investor: [ // registered server: product trainings for registered BAs
    { key: 'R1', type: 'Monthly', day: 23, hour: 17, min: 45, duration: 60, topic: 'Product Training: debt funds and corporate FDs', agenda: 'Where debt funds fit, FD issuer ratings, common client questions.', speakers: 'L&D team' },
    { key: 'R2', type: 'Quarterly', day: 51, hour: 17, min: 45, duration: 90, topic: 'Masterclass: growing your SIP book', agenda: 'SIP retention, step-ups, using the platform reports.', speakers: 'Robert Brown (President)' },
    { key: 'R3', type: 'Monthly', day: 79, hour: 17, min: 45, duration: 60, topic: 'Product Training: NCD issues this quarter', agenda: 'Open NCD issues, ratings, payout options, how to place orders.', speakers: 'L&D team' },
    { key: 'R4', type: 'Monthly', day: 102, hour: 17, min: 45, duration: 60, topic: 'Product Training: SIF explained', agenda: 'What a SIF is, who it suits, minimums and paperwork.', speakers: 'L&D team' },
    // product owner 28 Dec 2026: the weekly Portal Training 1-Many for newly registered BAs - one recurring series (Saturdays,
    // a person registers for one session)
    { key: 'PT', type: 'Special', meetType: 'Portal Training', day: 3, hour: 11, min: 0, duration: 45, topic: 'Portal Training (weekly)', agenda: 'Logging in, placing orders, reports and payouts on the platform.', speakers: 'L&D team',
      registration: 'one', recurrence: { freq: 'weekly', interval: 1, weekdays: [6], end: { mode: 'after', count: 15 } } },
  ],
}
/** Start time of a planned meet: window start + day, moved forward past Sundays and holidays. */
export function meetStart(windowStart, p) {
  let d = windowStart + p.day * 86400000
  while (new Date(d).getDay() === 0 || holidayName(d)) d += 86400000
  const x = new Date(d); x.setHours(p.hour, p.min, 0, 0); return x.getTime()
}
/** Fictional work email of an employee, as the B2C seed gives users (meetings need it). */
export const workEmail = (name) => `${String(name).trim().toLowerCase().replace(/[^a-z]+/g, '.')}@mhfs.example`

// Each RM works differently: volume, how often people pick up, how often a call ends in a follow-up.
// u_is12 joined in the middle of the period and ramps up over three weeks (no calls before joining).
export const JOINED = { u_is12: '2026-11-02' }
export function rmProfile(id) {
  return {
    volume: 0.86 + h32(id + 'vol') * 0.26, // 0.86 .. 1.12 of the team's normal day
    connect: 0.88 + h32(id + 'con') * 0.24, // multiplies the connect chance
    followup: 0.85 + h32(id + 'fu') * 0.3, // multiplies the chance of a Followup outcome
  }
}
/** 'off' (leave, holiday, Sunday, not joined yet) | 'half' (half day) | a number = ramp-up factor (0..1] for a new joiner, else 1. */
export function rmDay(id, dayStart) {
  if (new Date(dayStart).getDay() === 0 || holidayName(dayStart)) return 'off'
  const k = iso(dayStart)
  if (JOINED[id] && k < JOINED[id]) return 'off'
  const x = h32(id + '|' + k)
  if (x < 0.045) return 'off' // about one leave day a month
  if (x < 0.065) return 'half'
  if (JOINED[id]) { const days = (dayStart - new Date(JOINED[id] + 'T00:00:00').getTime()) / 86400000; if (days < 21) return Math.max(0.35, days / 21) }
  return 1
}
