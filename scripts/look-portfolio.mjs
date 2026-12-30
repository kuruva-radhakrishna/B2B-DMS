// node scripts/look-portfolio.mjs [base] - Portfolio & Insights: transactions over time (weekly / monthly, each view) and the client profile.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5176'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/investors'); await page.waitForTimeout(6000)
// a BA with business: the row with the largest AUM figure is not needed; the first few rows usually have some
let found = false
for (let i = 0; i < 8 && !found; i++) {
  await page.goto(BASE + '/#/investors'); await page.waitForTimeout(3000)
  await page.locator('tbody tr').nth(i).click(); await page.waitForTimeout(3000)
  const tab = page.getByText(/Portfolio/).filter({ visible: true }).first(); if (!(await tab.count())) continue
  await tab.click(); await page.waitForTimeout(3500)
  found = (await page.getByTestId('portfolio-timeline').count()) > 0
}
console.log('timeline found:', found)
if (found) {
  const tl = page.getByTestId('portfolio-timeline')
  console.log('totals:', (await page.getByTestId('timeline-totals').innerText()).replace(/\s+/g, ' '))
  for (const period of ['monthly', 'weekly']) {
    await tl.locator(`[data-period=${period}]`).click()
    for (const metric of ['amount', 'txns', 'clients', 'ticket']) {
      await tl.locator(`[data-metric=${metric}]`).click(); await page.waitForTimeout(400)
      await tl.screenshot({ path: path.join(OUT, `pf-${period}-${metric}.png`) })
    }
  }
  await page.getByTestId('portfolio-sipbook').scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(OUT, 'pf-sipbook.png') })
  await page.getByTestId('portfolio-profile').screenshot({ path: path.join(OUT, 'pf-profile.png') })
  console.log('profile heads:', (await page.getByTestId('profile-heads').innerText()).replace(/\s+/g, ' '))
}
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
