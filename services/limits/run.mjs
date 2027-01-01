// One check of one website's time limits: node services/limits/run.mjs prospect|registered
// The website's own rule files run here unchanged (the same loader and plain store as the seed generator), on the data as
// its server holds it now. Only the changed records are sent back, with the version they are based on: if somebody saved in
// between, the server refuses and the check starts again on the new data, so nobody's work is overwritten and nothing is
// done twice.
import { register } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
import { ROOT, loadEnv } from '../lib/common.mjs'

const site = process.argv[2]
const env = loadEnv()
const SITES = {
  prospect: { app: 'unregistered-dms', port: env.P_API_PORT, key: env.P_API_KEY },
  registered: { app: 'registered-dms', port: env.I_API_PORT, key: env.I_API_KEY },
}
const cfg = SITES[site]
if (!cfg) { console.error('usage: node services/limits/run.mjs prospect|registered'); process.exit(1) }

const seedgen = path.join(ROOT, 'scripts', 'seedgen')
const srcRoot = path.join(ROOT, 'apps', cfg.app, 'src')
register(pathToFileURL(path.join(seedgen, 'loader.mjs')).href, { parentURL: import.meta.url, data: { srcRoot, dbShim: path.join(seedgen, 'plain-db.mjs') } })
globalThis.__SITE_KEY = site
globalThis.__simNow = () => Date.now()

const { setState } = await import(pathToFileURL(path.join(seedgen, 'plain-db.mjs')).href)
const { runClocks } = await import(pathToFileURL(path.join(srcRoot, 'services', 'lifecycle.js')).href)
const { snapshotOf, __smallSaves } = await import('@mh/core-ui/sync.js')

const LOCAL = ['sessionUserId', 'activeCall', 'pendingLog', 'pendingConvert'] // per-tab values, never on the server
const host = !env.HOST || env.HOST === '0.0.0.0' ? '127.0.0.1' : env.HOST
const url = `http://${host}:${cfg.port}/api/state`
const headers = { 'x-api-key': cfg.key, 'content-type': 'application/json' }
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function load() {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url, { headers }); if (r.ok) return await r.json(); throw new Error(`the server answered ${r.status}`) } catch (e) { if (i >= 11) throw e; await wait(5000) }
  }
}
const text = (n, one, many) => `${n} ${n === 1 ? one : many}`

async function check() {
  for (let attempt = 1; attempt <= 5; attempt++) {
    const { version, state } = await load()
    if (!state) return 'no data yet'
    const before = snapshotOf(state, LOCAL)
    const stage = new Map(state.clients.map((c) => [c.id, c.stage])); const open = new Set((state.tasks || []).filter((t) => t.status !== 'Expired').map((t) => t.id))
    const s = setState(state)
    s.sessionUserId = null // done by the system, not by a person
    // Registered B2B: moves to the Inactive BA Queue once a day; the website keeps the day of the last one (services/jobs.js)
    const today = new Date().toDateString(); const daily = site === 'registered' && s.jobs?.lastDailyRun !== today
    runClocks(daily)
    if (daily) s.jobs = { ...(s.jobs || {}), lastDailyRun: today }
    const ops = __smallSaves.opsBody(before, snapshotOf(s, LOCAL))
    const moved = s.clients.filter((c) => stage.get(c.id) !== c.stage).length
    const expired = s.tasks.filter((t) => t.status === 'Expired' && open.has(t.id)).length
    if (!ops) return 'nothing was due'
    let r
    // a busy computer can lose the connection in between: again from the start. If the save had arrived after all, nothing is due any more
    try { r = await fetch(url, { method: 'PATCH', headers, body: `{"version":${version},"savedBy":"time limits","ops":{${ops}}}` }) } catch { await wait(2000 * attempt); continue }
    if (r.ok) return `${text(moved, 'client', 'clients')} moved, ${text(expired, 'task', 'tasks')} expired`
    if (r.status !== 409) throw new Error(`the save was refused (${r.status})`)
    await wait(500 * attempt) // somebody saved in between: again, on the new data
  }
  throw new Error('the data kept changing; the next check does it')
}

try { console.log(`[limits] ${site}: ${await check()}`); process.exit(0) } catch (e) { console.error(`[limits] ${site}: ${e.message}`); process.exit(1) }
