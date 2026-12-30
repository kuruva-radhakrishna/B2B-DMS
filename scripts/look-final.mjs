// node scripts/look-final.mjs [base] [login] - screenshots of L&D, Documents, Quiz, Broadcasts and a Junk record's History into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const WHO = process.argv[3] || 'MHF500001'
const tag = BASE.slice(-4)
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', WHO); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
const shot = async (route, name, wait = 2500) => { await page.goto(BASE + '/#' + route); await page.waitForTimeout(wait); await page.screenshot({ path: path.join(OUT, `final-${tag}-${name}.png`) }); console.log('saved', name, page.url()) }
await shot('/lnd', 'lnd')
await shot('/documents', 'documents', 4000)
await shot('/quiz', 'quiz', 3000)
await shot('/broadcasts', 'broadcasts')
const id = await page.evaluate(() => { const db = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db'); return db.clients.find((c) => c.stage === 'Junk' && c.junkRule === 'A1')?.id || null })
if (id) await shot(`/record/${id}?tab=history`, 'junk-history', 3000)
console.log('console errors:', errors.length ? '\n  ' + [...new Set(errors)].slice(0, 10).join('\n  ') : 'none')
await browser.close()
