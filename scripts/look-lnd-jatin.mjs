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
await page.goto(BASE + '/#/lnd/enrolments'); await page.waitForTimeout(8000)
await page.getByText('Jatin').first().click(); await page.waitForTimeout(2000); console.log('before:', (await page.locator('[data-testid=enrol-step]').allTextContents()).map((x) => x.replace(/\s+/g, ' ').slice(0, 70)).join(' || ')); await page.locator('[data-testid=\'sim-Yes, send next\']').click(); await page.waitForTimeout(2500); console.log('after:', (await page.locator('[data-testid=enrol-step]').allTextContents()).map((x) => x.replace(/\s+/g, ' ').slice(0, 70)).join(' || '))
const dlg = page.locator('[data-testid=enrol-detail]').first()
await page.screenshot({ path: path.join(OUT, 'lnd-jatin.png'), clip: await dlg.boundingBox() })
console.log('due:', await page.locator('[data-testid=enrol-step-due]').allTextContents(), 'wait:', await page.locator('[data-testid=enrol-sim-wait]').allTextContents())
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()


