// node scripts/look-products.mjs [base] - Track form: can several Products be ticked?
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
const errors = []; page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)) })
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/lnd/tracks'); await page.waitForTimeout(8000)
await page.locator('[data-testid=track-create]').click(); await page.waitForTimeout(1500)
const dlg = page.locator('[role=dialog]').last()
const boxes = dlg.locator('label:has(input[type=checkbox])')
const state = async () => (await boxes.evaluateAll((ls) => ls.map((l) => `${l.innerText.trim()}:${l.querySelector('input').checked ? 'Y' : '-'}`))).join(' ')
console.log('start  ', await state())
for (const name of ['MF Debt', 'MF SIF', 'FD']) { await dlg.locator('label', { hasText: new RegExp('^\\s*' + name + '\\s*$') }).first().click(); await page.waitForTimeout(300); console.log('click ' + name.padEnd(8), await state()) }
await dlg.screenshot({ path: path.join(OUT, 'track-products.png') })
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
