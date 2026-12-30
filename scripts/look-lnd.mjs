// node scripts/look-lnd.mjs [base] [login] - screenshots of the sidebar and the L&D page (one entry, tabs inside) into .tmp/look.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5175'
const WHO = process.argv[3] || 'MHF500001'
const tag = `${BASE.slice(-4)}-${WHO}`
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
const errors = []; page.on('console', (m) => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 180000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 180000 })
await page.fill('input[autocomplete=username]', WHO); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 180000 })
console.log('sidebar:', (await page.locator('aside nav a, aside nav button').allInnerTexts()).map((s) => s.trim()).filter(Boolean).join(' | '))
await page.locator('aside nav a', { hasText: 'L&D' }).first().click()
await page.waitForSelector('[data-testid=lnd-tabs]', { timeout: 30000 }); await page.waitForTimeout(1200)
console.log('url', page.url(), 'tabs:', (await page.locator('[data-testid=lnd-tabs] a').allInnerTexts()).map((s) => s.trim()).join(' | '))
await page.screenshot({ path: path.join(OUT, `lnd-${tag}-1.png`) })
await page.locator('[data-testid=lnd-tab-tracks]').click(); await page.waitForTimeout(1200)
await page.screenshot({ path: path.join(OUT, `lnd-${tag}-2-tracks.png`) }); console.log('url', page.url())
console.log('console errors:', errors.length ? '\n  ' + [...new Set(errors)].slice(0, 10).join('\n  ') : 'none')
await browser.close()
