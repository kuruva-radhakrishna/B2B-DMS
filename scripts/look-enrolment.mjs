// node scripts/look-enrolment.mjs [base] [trackId] - open a track's enrolment list and the first enrolment, into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const TRACK = process.argv[3] || 'TR-000046'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/lnd/enrolments?track=' + TRACK); await page.waitForTimeout(6000)
console.log('rows:', (await page.locator('tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').slice(0, 150)).join('\n  '))
await page.locator('tbody tr').first().click(); await page.waitForTimeout(2500)
await page.screenshot({ path: path.join(OUT, 'enrolment-done.png'), fullPage: true })
console.log('detail:', await page.locator('[data-testid=enrol-detail]').count(), 'summary:', await page.locator('summary').count())
const d = page.locator('[data-testid=enrol-detail]')
if (await d.count()) console.log((await d.innerText()).replace(/\n+/g, ' | ').slice(0, 1500))
await browser.close()
