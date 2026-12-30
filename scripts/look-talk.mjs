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
await page.getByText('Overview', { exact: true }).first().click(); await page.waitForTimeout(1500); const tt = page.getByText('Talk time', { exact: true }); const nT = await tt.count(); for (let i = 0; i < nT; i++) { const bb = await tt.nth(i).boundingBox(); if (bb && bb.y < 500) { await tt.nth(i).click(); break } } ; await page.waitForTimeout(1500)
const cols = page.locator('div.rounded-t-5'); const k = await cols.count(); const el = cols.nth(20); await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.7); await page.waitForTimeout(600)
await page.screenshot({ path: path.join(OUT, 'talk-trend.png'), clip: { x: 240, y: Math.max(0, b.y - 380), width: 1200, height: 520 } })
console.log('caption:', await page.getByText(/previous|earlier data/i).first().innerText().catch(() => 'none'))
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()





