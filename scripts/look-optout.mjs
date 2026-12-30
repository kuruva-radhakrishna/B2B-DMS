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
await page.goto(BASE + '/#/broadcasts/list/BLP-fd'); await page.waitForTimeout(9000)
const row = page.locator('a[href*="#/record/"]').first()
await page.screenshot({ path: path.join(OUT, 'optout-list.png') }); console.log('text:', (await page.locator('main').innerText()).replace(/\s+/g,' ').slice(0,600)); console.log('record links:', await page.locator('a[href*="#/record/"]').count())
await page.goto(BASE + '/#/record/CRM-LEAD-2026-10326'); await page.waitForTimeout(7000); console.log('record:', page.url())
const panel = page.locator('[data-testid=panel-bc-lists]')
console.log('panel:', (await panel.innerText()).replace(/\s+/g, ' ').slice(0, 300))
await panel.screenshot({ path: path.join(OUT, 'optout-panel.png') })
await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(1500)
await page.locator('[data-testid=record-more]').click(); await page.waitForTimeout(800)
await page.screenshot({ path: path.join(OUT, 'optout-phone-menu.png') })
await page.getByText('Opt out of product updates…').click(); await page.waitForTimeout(1000)
await page.screenshot({ path: path.join(OUT, 'optout-phone-dialog.png') })
console.log('dialog:', (await page.locator('[data-testid=product-optout]').innerText()).replace(/\s+/g, ' ').slice(0, 300))
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()