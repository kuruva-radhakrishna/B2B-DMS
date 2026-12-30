// node scripts/e2e-cleanup-tracks.mjs <base> <trackId...> - end each track's open enrolments ("Track retired") through the
// UI, then archive the track. Used to tidy up after e2e-one-to-one.mjs runs.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const p = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; p.on('pageerror', (e) => errors.push(String(e)))
await p.goto(BASE + '/#/login', { timeout: 300000 }); await p.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await p.fill('input[autocomplete=username]', 'MHF500001'); await p.click('button[type=submit]')
await p.waitForSelector('nav a', { timeout: 300000 }); await p.waitForTimeout(4000)
const pickOption = async (trigger, name) => { await trigger.click(); await p.waitForTimeout(400); await p.getByRole('option', { name, exact: true }).click(); await p.waitForTimeout(400) }
for (const id of process.argv.slice(3)) {
  await p.goto(BASE + '/#/lnd/enrolments?track=' + id); await p.waitForTimeout(4000)
  const open = p.locator('tbody tr', { hasText: /Active|Waiting for help|Paused/ })
  let ended = 0
  for (let guard = 0; guard < 5 && await open.count(); guard++) {
    await open.first().click(); await p.waitForTimeout(1500)
    await p.locator('[data-testid=enrol-end]').click(); await p.waitForTimeout(600)
    await pickOption(p.locator('[data-testid=end-reason] button, [data-testid=end-reason]').first(), 'Track retired')
    await p.locator('[data-testid=end-confirm]').click(); await p.waitForTimeout(1500); ended++
    await p.goto(BASE + '/#/lnd/enrolments?track=' + id); await p.waitForTimeout(3000)
  }
  await p.goto(BASE + '/#/lnd/tracks?track=' + id); await p.waitForTimeout(3000)
  const b = p.getByRole('button', { name: 'Archive' }); if (await b.count()) { await b.click(); await p.waitForTimeout(1500) }
  const archived = /Archived/.test(await p.locator('[data-testid=track-page]').innerText())
  console.log(`${id}: ended ${ended} enrolment(s), ${archived ? 'archived' : 'NOT archived'}`)
}
await p.waitForTimeout(4000) // let the last save reach the server
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
