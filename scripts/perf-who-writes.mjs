// node scripts/perf-who-writes.mjs [base] - which top-level keys of the store change while a signed-in tab sits idle (dev server: Pinia gives the keys).
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://localhost:5175'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext()).newPage()
await page.goto(BASE + '/#/login', { timeout: 180000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 180000 })
await page.fill('input[autocomplete=username]', process.argv[3] || 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 180000 })
await page.waitForTimeout(8000)
await page.evaluate(() => {
  const db = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db')
  window.__w = {}
  db.$subscribe((m) => {
    const ev = Array.isArray(m.events) ? m.events : m.events ? [m.events] : []
    const keys = ev.length ? ev.map((e) => `${e.target && Array.isArray(e.target) ? '[list]' : ''}${e.key}`) : [m.type]
    for (const k of keys) window.__w[k] = (window.__w[k] || 0) + 1
  }, { detached: true, flush: 'sync' })
})
await page.waitForTimeout(30000)
console.log('store writes in 30 idle seconds:', JSON.stringify(await page.evaluate(() => window.__w)))
await browser.close()
