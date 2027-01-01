// Meetings: Admin settings (Settings → Meetings) and their defaults, the same in both websites (code only, no data).
// Each website keeps its own values in its own store (db.settings.meetings). docs/MEETINGS_V3_REPORT.md

export const MEET_DEFAULTS = Object.freeze({
  reminderDaysBefore: 3, // DECISION-MEET-V1-03 (default, confirm): remind the IS 3 days before ...
  reminderHoursBefore: 1, // ... and 1 hour before the monthly meet
  fullPct: 50, // B2B_07 §14.2: the 50% attendance threshold = the "Full" level (Full ≥ 50% of the actual meeting length); "Attended" in reports stays >= 1 minute (B2C meaning)
  partialPct: 25, //   Partial 25–49%, Brief < 25%
  lateMinutes: 10, // DECISION-MEET-V1-05 (default, confirm): joined late / left early by more than 10 minutes
  followUpDays: 2, // DECISION-MEET-V1-06 (default, confirm): follow-up window after the meet
  outcomeDays: 30, // DECISION-MEET-V1-07 (default, confirm): outcome window after the meet
  uploadMaxGb: 5, // DECISION-MEET-20 (default, confirm): 5 GB per file; no length limit (length doesn't affect storage, size does)
  missingRecordingHours: 24, // every meeting must have a recording (product owner, 28 Dec 2026): "Recording missing" this long after the end
  recordingEscalateHours: 48, // 28 Dec 2026: still missing this long after that, the owner's senior and Admin are told once
})

/** Bounds the settings page enforces (and the services assume). */
export const MEET_LIMITS = Object.freeze({
  reminderDaysBefore: [1, 14], reminderHoursBefore: [0, 12], fullPct: [2, 100], partialPct: [1, 99], lateMinutes: [1, 60],
  followUpDays: [1, 14], outcomeDays: [1, 180], uploadMaxGb: [0.1, 20], missingRecordingHours: [1, 168], recordingEscalateHours: [1, 336],
})

/** The stored settings with any missing value filled from the defaults. */
export const meetSettingsOf = (stored) => ({ ...MEET_DEFAULTS, ...(stored || {}) })

/** Problems with a settings draft, as plain sentences (empty = valid). */
export function meetSettingsProblems(s) {
  const out = []
  for (const [k, [lo, hi]] of Object.entries(MEET_LIMITS)) {
    const v = Number(s[k])
    if (!Number.isFinite(v) || v < lo || v > hi) out.push(`${LABELS[k]} must be between ${lo} and ${hi}.`)
  }
  if (Number(s.partialPct) >= Number(s.fullPct)) out.push('"Partial from" must be lower than "Full from".')
  return out
}
const LABELS = {
  reminderDaysBefore: 'Days before', reminderHoursBefore: 'Hours before', fullPct: 'Full from', partialPct: 'Partial from', lateMinutes: 'Late and early threshold',
  followUpDays: 'Follow-up window', outcomeDays: 'Outcome window', uploadMaxGb: 'Largest file', missingRecordingHours: 'Missing recording after', recordingEscalateHours: 'Missing recording escalation',
}

/**
 * DECISION-MEET-V1-25 (default, confirm): DMS users have no email today. Google invites and attendance matching need one,
 * so each user gets a fictional work address built from their name. The real system uses the company directory.
 */
export const workEmail = (name) => `${String(name || 'user').toLowerCase().replace(/[^a-z ]/g, '').trim().split(/\s+/).join('.')}@mhfs.example`
