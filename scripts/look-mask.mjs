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
const firstCells = async (n = 3) => (await page.locator('tbody tr').evaluateAll((rows, n) => rows.slice(0, n).map((r) => r.innerText.replace(/\s+/g, ' ').slice(0, 160)), n))
for (const p of ['/pool', '/prospects', '/junk', '/call-logs']) { await page.goto(BASE + '/#' + p); await page.waitForTimeout(6000); console.log(p, '\n  ' + (await firstCells()).join('\n  ')) }
await page.goto(BASE + '/#/prospects'); await page.waitForTimeout(5000)
await page.locator('tbody tr').first().click(); await page.waitForTimeout(5000)
await page.getByText('Data', { exact: true }).first().click(); await page.waitForTimeout(2500)
const txt = await page.locator('main').innerText(); console.log('record phones:', (txt.match(/(\+91[\s\d]{10,14}|\b[6-9]\d{9}\b|[\w.]+@[\w.]+)/g) || []).slice(0, 4).join(' | '), ' masked chars present:', /XXXX|•••/.test(txt))
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()