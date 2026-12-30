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
await page.goto(BASE + '/#/dashboard'); await page.waitForTimeout(14000)
await page.getByText('Calling', { exact: true }).first().click(); await page.waitForTimeout(2500)
const sc = () => page.evaluate(() => document.querySelector('[data-testid=dash-scroll]').scrollTop)
await page.locator('[data-testid=dash-heat-4-17]').scrollIntoViewIfNeeded(); await page.waitForTimeout(500)
const before = await sc()
await page.locator('[data-testid=dash-heat-4-17]').click(); await page.waitForTimeout(800)
const items = page.locator('[data-testid=drill-item]'); if (await items.count()) { await items.first().click() }
await page.waitForTimeout(3000); console.log('list url:', page.url().slice(0, 80))
await page.getByText('Back to Dashboard').first().click(); await page.waitForTimeout(8000)
const after = await sc(); console.log('scroll before:', before, 'after link:', after)
await page.screenshot({ path: path.join(OUT, 'dash-back.png') })
await page.locator('[data-testid=dash-heat-4-17]').click(); await page.waitForTimeout(800); if (await items.count()) { await items.first().click() }
await page.waitForTimeout(3000); await page.goBack(); await page.waitForTimeout(8000)
console.log('after browser back:', await sc())
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()

