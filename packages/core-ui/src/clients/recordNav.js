// Prev / Next between records (product owner 29 Dec 2026, as in the first B2B prototype): opening a record from a client
// list remembers that list's order (after its search, filters and sort) for this browser tab, so the record page can step
// to the next one without going back. Kept in sessionStorage: a reload keeps it, a new tab starts without one.
const KEY = 'dms-record-nav'

/** Remember the list a record was opened from. ids: the list's rows in order; label: e.g. "Prospects". */
export function setRecordNav(ids, label = '') {
  try { sessionStorage.setItem(KEY, JSON.stringify({ ids: ids.slice(0, 5000), label })) } catch { /* storage full or blocked: no pager */ }
}

/** Where `id` sits in the remembered list, skipping records that no longer open (`exists(id)` false).
 *  null when the record was not opened from a list or is its only row. Next wraps to the first row (prototype). */
export function recordNavFor(id, exists = () => true) {
  let nav
  try { nav = JSON.parse(sessionStorage.getItem(KEY) || 'null') } catch { nav = null }
  if (!nav?.ids?.length) return null
  const ids = nav.ids.filter((x) => x === id || exists(x))
  const i = ids.indexOf(id)
  if (i < 0 || ids.length < 2) return null
  return { index: i, total: ids.length, label: nav.label, prev: i > 0 ? ids[i - 1] : null, next: i < ids.length - 1 ? ids[i + 1] : ids[0], wrapped: i === ids.length - 1 }
}
