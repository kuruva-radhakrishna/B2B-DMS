// 30 Dec 2026: Portfolio additions from the old prototype's reference (dates, refresh, 90-day clients, cadence,
// per-product clients / last purchase, interested-not-held, top-client concentration).
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../services/lib/common.mjs'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
page.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 800)))
const BASE = 'http://127.0.0.1:5176'
const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '(none)')).replace(/\s+/g, ' ').trim()
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]'); await page.waitForSelector('nav a', { timeout: 300000 })
const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['BA071308']
for (const id of ids) {
  await page.goto(BASE + `/#/record/${id}?tab=portfolio`); await page.waitForSelector('[data-testid=portfolio-kpis], [data-testid=portfolio-empty], [data-testid=portfolio-unknown]', { timeout: 60000 }).catch(() => {})
  await page.waitForTimeout(1500)
  console.log(`--- ${id}`)
  for (const t of ['portfolio-self', 'portfolio-active90', 'timeline-cadence', 'timeline-redemption-ratio', 'portfolio-wanted', 'portfolio-not-held', 'profile-top-clients', 'portfolio-empty']) console.log(t.padEnd(26), await txt(`[data-testid=${t}]`))
  console.log('recent activity'.padEnd(26), (await page.locator('[data-testid=portfolio-dates] [data-date]').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ')).join(' | '))
  console.log('mix-sub'.padEnd(26), (await page.locator('[data-testid=mix-sub]').allInnerTexts()).slice(0, 4).join(' | '))
  await page.click('[data-testid=portfolio-refresh]').catch((e) => console.log('refresh click failed', e.message)); await page.waitForTimeout(1500)
  console.log('after refresh, kpis:', await page.locator('[data-testid=portfolio-kpis]').count())
  await page.screenshot({ path: path.join(ROOT, '..', '.tmp', 'look', `pf-ref-${id}.png`), fullPage: true })
}
await browser.close()
