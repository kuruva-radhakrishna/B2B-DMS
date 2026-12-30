import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../services/lib/common.mjs'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
page.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 1500)))
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.type(), m.text().slice(0, 600)) })
const BASE = 'http://127.0.0.1:5176'
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]'); await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/record/BA071308?tab=activity'); await page.waitForTimeout(4000)
await page.locator('button:has(.lucide-layout-grid)').first().click(); await page.waitForTimeout(2000)
console.log('status:', (await page.locator('[data-testid=ownership-status]').innerText().catch(() => 'none')).replace(/\n/g, ' ')); await page.locator('[role=dialog]').screenshot({ path: path.join(ROOT, '..', '.tmp', 'look', 'ownership-status.png') })
console.log('dialog count', await page.locator('[role=dialog]').count())
await browser.close()
