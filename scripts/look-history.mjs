// node scripts/look-history.mjs [base] [recordId] - History tab of a record (Admin), folded and opened, into .tmp/look.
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
const errors = []; page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
const id = process.argv[3] || await page.evaluate(() => { const db = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db'); return db.clients.find((c) => c.stage === 'Junk' && c.junkRule === 'A1')?.id })
await page.goto(`${BASE}/#/record/${id}?tab=history`); await page.waitForTimeout(3000)
await page.screenshot({ path: path.join(OUT, 'history-folded.png') }); console.log('record', id, 'groups', await page.locator('[data-testid=history-group]').count())
await page.locator('[data-testid=history-group-toggle]').first().click(); await page.waitForTimeout(800)
await page.screenshot({ path: path.join(OUT, 'history-open.png') })
console.log('page errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
