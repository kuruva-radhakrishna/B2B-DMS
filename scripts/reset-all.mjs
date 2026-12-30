// npm run reset:all - returns both websites, the bridge and the simulator to their seeds.
// Running services are reset through their APIs; stopped ones have their data files removed.
import fs from 'node:fs'
import path from 'node:path'
import { loadEnv, dataDirOf, renameRetry, rmRetry } from '../services/lib/common.mjs'

const env = loadEnv()
// 'ok' | 'down' (nothing listening: safe to remove its files) | 'failed' (it answered or was slow: never remove files under a
// running service; 28 Dec 2026, u-api's large seed took over 3 s, its folder was removed under it and it crashed on the next save)
const call = async (url, key) => {
  try { const r = await fetch(url, { method: 'POST', headers: key ? { 'x-api-key': key } : {}, signal: AbortSignal.timeout(120000) }); return r.ok ? 'ok' : 'failed' }
  catch (e) { return e?.cause?.code === 'ECONNREFUSED' ? 'down' : 'failed' }
}
const targets = [
  ['u-api', `http://127.0.0.1:${env.P_API_PORT}/api/reset`, env.P_API_KEY, [dataDirOf('u-api')]],
  ['r-api', `http://127.0.0.1:${env.I_API_PORT}/api/reset`, env.I_API_KEY, [dataDirOf('r-api')]],
  ['bridge', `http://127.0.0.1:${env.BRIDGE_PORT}/reset`, null, []],
  ['content', `http://127.0.0.1:${env.CONTENT_PORT}/content/reset`, env.P_API_KEY, [dataDirOf('content')]],
  ['tp-sim', `http://127.0.0.1:${env.TP_SIM_PORT}/console/reset`, null, [dataDirOf('tp-sim')]],
  ['meet-sim', `http://127.0.0.1:${env.MEET_SIM_PORT}/console/reset`, null, [dataDirOf('meet-sim')]],
]
for (const [name, url, key, dirs] of targets) {
  const res = await call(url, key)
  if (res === 'ok') { console.log(`${name}: reset through its API`); continue }
  if (res === 'failed') { console.log(`${name}: RUNNING but its reset failed - files left alone; stop it and run this again`); process.exitCode = 1; continue }
  for (const d of dirs) rmRetry(d)
  if (name === 'bridge') {
    const data = dataDirOf('bridge')
    for (const f of ['bridge-state.json']) fs.rmSync(path.join(data, f), { force: true })
    for (const f of ['audit.jsonl', 'family-log.jsonl']) if (fs.existsSync(path.join(data, f))) renameRetry(path.join(data, f), path.join(data, f.replace('.jsonl', `-archived-${Date.now()}.jsonl`)))
  }
  console.log(`${name}: not running - data files cleared`)
}
console.log('Done. Open (or reload) both websites: the first one to load writes its fresh seed.')
