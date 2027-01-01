// limits: applies the time limits by itself, also when nobody has a website open (31 Dec 2026). Before, they were applied
// only when somebody opened the website.
//   Prospect B2B    90 days without a call, 730 days with one RM, end of the 30 days in the Inactive Pool, clients who now
//                   match a BA leave the Pool, tasks past their due time
//   Registered B2B  Active to Inactive, moves to the Inactive BA Queue (once a day, as before), scheduled
//                   deals and tasks past their time
// It has no rules and no data of its own: run.mjs loads each website's own rule files (runClocks in services/lifecycle.js)
// and saves only what changed through that website's own server. Checked at start and at one minute past every hour.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT, writePid } from '../lib/common.mjs'

const RUN = path.join(path.dirname(fileURLToPath(import.meta.url)), 'run.mjs')
let busy = false

const runSite = (site) => new Promise((resolve) => {
  // a separate process per website: each needs its own rule files, and the memory for the data is given back when it ends
  const child = spawn(process.execPath, [RUN, site], { cwd: ROOT, env: process.env, stdio: ['ignore', 'inherit', 'inherit'] })
  child.on('error', (e) => { console.error(`[limits] ${site}: ${e.message}`); resolve(false) })
  child.on('exit', (code) => resolve(code === 0))
})
async function check() {
  if (busy) return
  busy = true
  try {
    await runSite('prospect'); await runSite('registered') // one after the other; a check that failed is made again an hour later
  } finally { busy = false }
}
function next() {
  const at = new Date(); at.setHours(at.getHours() + 1, 1, 0, 0) // 12:01 AM, 1:01 AM ... on this computer's clock
  setTimeout(async () => { await check(); next() }, at.getTime() - Date.now())
}

writePid('limits')
console.log('[limits] time limits are checked now and at one minute past every hour')
setTimeout(check, 15000) // the websites open first
next()
