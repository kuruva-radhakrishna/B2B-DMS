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
await page.fill('input[autocomplete=username]', 'MHF500124'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/prospects'); await page.waitForTimeout(8000)
await page.locator('tbody tr').nth(3).click(); await page.waitForTimeout(4000)
const rec = page.url().replace(/\?.*$/, ''); console.log('record', rec)
await page.goto(rec + '?tab=learning'); await page.waitForTimeout(3000)
await page.waitForTimeout(3000); await page.screenshot({ path: path.join(OUT, 'lnd-learn.png') }); await page.locator('[data-testid=learning-enrol]').click({ timeout: 8000 }); await page.waitForTimeout(800)
const sel = page.locator('[data-testid=learning-track] select'); const opts = await sel.locator('option').allTextContents(); console.log('tracks', opts.join(' | '))
await sel.selectOption({ label: 'Become a Money Honey BA' }).catch(() => {})
await page.locator('[data-testid=learning-enrol-go]').click(); await page.waitForTimeout(6000)
await page.goto(rec + '?tab=whatsapp'); await page.waitForTimeout(4000)
await page.screenshot({ path: path.join(OUT, 'lnd-wa.png') })
console.log('quick reply blocks:', await page.locator('[data-testid=wa-quick-replies]').count())
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()



