// node scripts/look-teams.mjs [base] - Users list (team column, team filter) and Hierarchy legend, into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5176'
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1500, height: 1100 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text().slice(0, 300)) })
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/lnd/tracks?track=TR-000031'); await page.waitForTimeout(9000)
await page.screenshot({ path: path.join(OUT, 'trk-page.png'), fullPage: true })
console.log('cards:', await page.locator('[data-testid=step-row]').count())
await page.locator('[data-testid=step-msgs-2]').click(); await page.waitForTimeout(800)
await page.locator('[data-testid=step-msgs]').first().screenshot({ path: path.join(OUT, 'trk-quiz-msgs.png') })
await page.locator('[data-testid=step-msgs-2]').click()
await page.locator('[data-testid=step-msgs-4]').click(); console.log('titles:', (await page.locator('[data-testid=step-row] .font-medium.text-ink-gray-9').allInnerTexts()).join(' | ')); await page.waitForTimeout(800)
await page.locator('[data-testid=step-msgs]').first().screenshot({ path: path.join(OUT, 'trk-ext-msgs.png') })
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()