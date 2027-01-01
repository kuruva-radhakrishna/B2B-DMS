// npm run dev:all - starts the services and both websites, with labelled output and the local + LAN links.
import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import os from 'node:os'
import { ROOT, loadEnv } from '../services/lib/common.mjs'

const env = loadEnv()
const VITE = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
// --fast (npm run start:fast, 28 Dec 2026): build both websites once and serve the built files (vite preview, same ports and
// the same proxies) instead of the dev servers, which compile every file on demand and open much more slowly.
// Code changes then need the command again (it rebuilds); --no-build serves the last build.
const FAST = process.argv.includes('--fast')
if (FAST && !process.argv.includes('--no-build')) {
  for (const app of ['unregistered-dms', 'registered-dms']) {
    console.log(`[build] ${app} ...`)
    const r = spawnSync(process.execPath, [VITE, 'build', '--logLevel', 'warn'], { cwd: path.join(ROOT, 'apps', app), stdio: 'inherit', env: process.env })
    if (r.status !== 0) { console.error(`[build] ${app} failed`); process.exit(1) }
  }
}
const site = (port) => (FAST ? [VITE, 'preview', '--host', env.HOST, '--port', port, '--strictPort'] : [VITE, '--host', env.HOST])
const procs = [
  { name: 'u-api', color: 34, cmd: ['services/u-api/server.mjs'] },
  { name: 'r-api', color: 32, cmd: ['services/r-api/server.mjs'] },
  { name: 'tp-sim', color: 35, cmd: ['services/tp-sim/server.mjs'] },
  { name: 'bridge', color: 33, cmd: ['services/bridge/server.mjs'] },
  { name: 'content', color: 36, cmd: ['services/content/server.mjs'] },
  { name: 'meet-sim', color: 95, cmd: ['services/meet-sim/server.mjs'] },
  { name: 'limits', color: 90, cmd: ['services/limits/server.mjs'] }, // the 90 / 730-day limits and task expiry, without anybody opening a website
  { name: 'unregistered-dms', color: 94, cmd: site(env.PDMS_PORT), cwd: 'apps/unregistered-dms' },
  { name: 'registered-dms', color: 92, cmd: site(env.IDMS_PORT), cwd: 'apps/registered-dms' },
]
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const children = []
for (const p of procs) {
  if (only.length && !only.includes(p.name)) continue
  const child = spawn(process.execPath, p.cmd, { cwd: path.join(ROOT, p.cwd || '.'), env: process.env })
  const tag = `\x1b[${p.color}m[${p.name.padEnd(12)}]\x1b[0m `
  const pipe = (s) => s.on('data', (d) => String(d).split(/\r?\n/).filter(Boolean).forEach((l) => console.log(tag + l)))
  pipe(child.stdout); pipe(child.stderr)
  child.on('exit', (code) => console.log(tag + `stopped (${code ?? 'signal'})`))
  children.push(child)
}

const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address)
setTimeout(() => {
  const line = (label, port) => [`  ${label.padEnd(28)} http://localhost:${port}/`, ...lan.map((ip) => `  ${''.padEnd(28)} http://${ip}:${port}/   (LAN)`)].join('\n')
  console.log('\n' + '='.repeat(72))
  console.log('  Money Honey DMS split demo is starting')
  console.log(line('Prospect DMS (blue)', env.PDMS_PORT))
  console.log(line('Investor DMS (green)', env.IDMS_PORT))
  console.log(line('Transaction Platform SIMULATOR', env.TP_SIM_PORT))
  console.log(line('Meeting SIMULATOR (Zoom/Meet)', env.MEET_SIM_PORT))
  console.log('  Stop one service:  npm run stop:bridge   (start again: npm run start:bridge)')
  console.log('  Windows may ask once per port to allow network access: allow "Private networks" for LAN use.')
  console.log('='.repeat(72) + '\n')
}, 2500)

const stopAll = () => { for (const c of children) try { c.kill() } catch {} ; process.exit(0) }
process.on('SIGINT', stopAll); process.on('SIGTERM', stopAll)
