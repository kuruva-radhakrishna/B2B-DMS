// node scripts/look-portfolio-full.mjs [base] [n] - the whole Portfolio tab of the n-th BA, as tall screenshots.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = process.argv[2] || 'http://127.0.0.1:5176'
const N = Number(process.argv[3] || 0)
const OUT = path.join(ROOT, '..', '.tmp', 'look'); fs.mkdirSync(OUT, { recursive: true })
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/investors'); await page.waitForTimeout(6000); await page.keyboard.press('Escape')
await page.locator('tbody tr').nth(N).click(); await page.waitForTimeout(3000)
await page.locator('nav.dms-toolbar-scroll button', { hasText: 'Portfolio' }).first().click(); await page.waitForTimeout(4000)
const sc = page.locator('.dms-scroll.min-h-0.flex-1').first()
const h = await sc.evaluate((el) => el.scrollHeight)
await page.setViewportSize({ width: 1440, height: Math.min(9000, h + 200) }); await page.waitForTimeout(1500)
await page.screenshot({ path: path.join(OUT, `pf-full-${N}.png`), fullPage: false })
console.log('height', h, 'errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
