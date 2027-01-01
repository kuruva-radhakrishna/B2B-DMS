// Plain in-memory stand-in for the apps' Pinia store (src/stores/db.js), used by the seed generator and by the time-limit checks (services/limits).
// The real services (src/services/*.js) call useDb() and run unchanged; this gives them the same fields, getters
// and actions without Vue reactivity (which would make a 30,000-call replay very slow). Keep it in step with db.js.
let S = null
const idx = { users: new Map(), clients: new Map() }

function lookup(kind, list, id) {
  const m = idx[kind]
  let x = m.get(id)
  if (x && x.id === id) return x
  if (m.size !== list.length) { m.clear(); for (const e of list) m.set(e.id, e); x = m.get(id) }
  return x
}
export function setState(state) {
  S = state
  const def = (k, v) => Object.defineProperty(S, k, { value: v, enumerable: false, configurable: true, writable: true })
  Object.defineProperty(S, 'me', { get() { return lookup('users', S.users, S.sessionUserId) || null }, enumerable: false, configurable: true })
  def('userById', (id) => lookup('users', S.users, id))
  def('clientById', (id) => lookup('clients', S.clients, id))
  def('nextId', (prefix) => { S.seq++; return `${prefix}-${S.seq}` })
  def('newClientId', () => { S.seq++; return `PBA${100000 + (S.seq)}` })
  def('persist', () => {})
  def('addActivity', (clientId, type, text, extra = {}) => {
    S.activities.push({ id: S.nextId('A'), clientId, at: globalThis.__simNow(), actor: S.sessionUserId, type, text, ...extra })
  })
  idx.users.clear(); idx.clients.clear()
  return S
}
export const useDb = () => S
