import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../services/lib/common.mjs'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
page.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 800)))
const shot = (n) => page.screenshot({ path: path.join(ROOT, '..', '.tmp', 'look', n) })
const BASE = 'http://127.0.0.1:5176'
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]'); await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/deals'); await page.waitForTimeout(4000)
const body = await page.locator('body').innerText()
console.log('deals BA codes:', (body.match(/\bBA\d{6}\b/g) || []).slice(0, 5).join(' '), '| CID left:', (body.match(/\bCID\d+/g) || []).length)
await shot('ba-deals.png')
await page.goto(BASE + '/#/record/BA071308?tab=portfolio'); await page.waitForTimeout(6000)
const rec = await page.locator('body').innerText()
console.log('record header has BA071308:', rec.includes('BA071308'), '| portfolio mix:', await page.locator('[data-testid=portfolio-mix]').count())
await shot('ba-record.png')
await page.goto(BASE + '/#/clients'); await page.waitForTimeout(4000)
const cl = await page.locator('body').innerText()
console.log('clients BA codes:', (cl.match(/\bBA\d{6}\b/g) || []).slice(0, 5).join(' '), '| CID left:', (cl.match(/\bCID\d+/g) || []).length)
await browser.close()
