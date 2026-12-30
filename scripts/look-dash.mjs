// node scripts/look-dash.mjs [base] [login] [titles...] - screenshots of dashboard cards (found by title) into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const WHO = process.argv[3] || 'MHF500001'
const TITLES = process.argv.slice(4).length ? process.argv.slice(4) : ['Source quality', 'Calls by talk time', 'From first call to deal']
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', WHO); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/dashboard'); await page.waitForTimeout(8000)
for (const t of TITLES) {
  const el = page.getByText(t, { exact: true }).first()
  if (!(await el.count())) { console.log('not found:', t); continue }
  await el.scrollIntoViewIfNeeded(); await page.waitForTimeout(800)
  const card = el.locator('xpath=ancestor::*[contains(@class,"rounded")][1]')
  const f = path.join(OUT, `dash-${BASE.slice(-4)}-${t.replace(/\W+/g, '-').toLowerCase()}.png`)
  await ((await card.count()) ? card.first() : page).screenshot({ path: f }); console.log('saved', f)
}
console.log('console errors:', errors.length ? '\n  ' + [...new Set(errors)].slice(0, 10).join('\n  ') : 'none')
await browser.close()
