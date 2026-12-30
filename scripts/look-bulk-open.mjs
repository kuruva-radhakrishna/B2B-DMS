// node scripts/look-teams.mjs [base] - Users list (team column, team filter) and Hierarchy legend, into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text().slice(0, 300)) })
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
for (const t of ['past', 'upcoming']) {
  await page.goto(BASE + '/#/events/bulk?tab=' + t); await page.waitForSelector('[data-testid^=meet-row-]', { timeout: 120000 }); await page.waitForTimeout(800)
  const before = page.url(); const t0 = Date.now()
  await page.locator('tr[data-testid^=meet-row-]').first().click()
  await page.waitForTimeout(500); console.log(t, 'after 0.5s:', page.url())
  await page.waitForTimeout(8000); console.log(t, 'after 8.5s:', page.url(), '| tabs:', await page.locator('[data-testid^=meet-tab-]').count())
  await page.screenshot({ path: path.join(OUT, `bulk-open-${t}.png`) })
}
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()

