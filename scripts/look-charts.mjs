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
await page.locator('[data-testid=dash-heat-5-13]').scrollIntoViewIfNeeded(); await page.locator('[data-testid=dash-heat-5-13]').hover(); await page.waitForTimeout(400)
const card = page.locator('[data-testid=dash-heat-0-9]').locator('xpath=ancestor::div[@class][5]')
await page.screenshot({ path: path.join(OUT, 'heat-sat.png'), clip: await card.boundingBox() })
const targets = [['col', 'div.rounded-t-5'], ['line', '[data-testid=dash-line-chart]'], ['effort', '[data-testid=dash-effort-dot]'], ['dot', '[data-testid^=dv-dot-col-]']]
for (const [name, sel] of targets) {
  const els = page.locator(sel); const c = await els.count(); if (!c) { console.log(name, 'not on this page'); continue }
  const el = els.nth(Math.floor(c / 2)); await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height * 0.7); await page.waitForTimeout(500)
  const vp = page.viewportSize(); await page.screenshot({ path: path.join(OUT, `chart-hover-${name}.png`), clip: { x: Math.max(0, b.x - 300), y: Math.max(0, b.y - 250), width: 700, height: 420 } }); console.log(name, 'shot')
}
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()




