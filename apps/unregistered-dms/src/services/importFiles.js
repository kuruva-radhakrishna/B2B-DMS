// CSV helpers shared by the import wizard and Import History.
export const IMPORT_HEAD = ['first name', 'middle name', 'last name', 'mobile', 'email', 'city', 'state', 'pan']

/** Reads a CSV the way Excel and Google Sheets write it: quoted cells may hold commas, line breaks and "" for a quote. */
export function csvRows(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false
  const t = String(text || '').replace(/^\ufeff/, '')
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (quoted) { if (ch !== '"') cell += ch; else if (t[i + 1] === '"') { cell += '"'; i++ } else quoted = false; continue }
    if (ch === '"' && !cell.trim()) { cell = ''; quoted = true } else if (ch === ',') { row.push(cell); cell = '' } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = '' } else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean))
}
/** { rows } or { error }: the template's headings, in any order; First Name and Mobile must be there. */
export function readImport(text) {
  const [head, ...rest] = csvRows(text)
  const at = (k) => (head || []).findIndex((h) => h.toLowerCase().replace(/\s+/g, ' ') === k)
  const missing = ['first name', 'mobile'].filter((k) => at(k) < 0)
  if (missing.length) return { error: `This file has no ${missing.map((k) => (k === 'mobile' ? 'Mobile' : 'First Name')).join(' and ')} column. Use the headings of the CSV template.` }
  if (!rest.length) return { error: 'This file has headings but no rows.' }
  return { rows: rest.map((c) => Object.fromEntries(IMPORT_HEAD.map((k) => [k, at(k) >= 0 ? c[at(k)] || '' : '']))) }
}
/** The 10 digits of a mobile, with or without +91 or 0 in front; '' when it is anything else. */
export const cleanMobile = (v) => /^(?:\+?91|0)?(\d{10})$/.exec(String(v || '').replace(/[\s().-]/g, ''))?.[1] || ''
/** Why a row cannot be imported ('' = it can). */
export const rowProblem = (r) => (!r['first name'] ? 'First Name' : !cleanMobile(r.mobile) ? 'Mobile' : r.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email) ? 'Email' : r.pan && !/^[A-Z]{5}\d{4}[A-Z]$/i.test(r.pan) ? 'PAN' : '')

export function downloadCsv(name, csv) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }))
  a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
