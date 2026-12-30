import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const BASE = 'http://127.0.0.1:5176'; const NAME = process.argv[2] || 'Geeta Joshi'
const OUT = path.join(ROOT, '..', '.tmp', 'look')
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
const errors = []; page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]')
await page.waitForSelector('nav a', { timeout: 300000 })
await page.goto(BASE + '/#/investors'); await page.waitForTimeout(5000); await page.keyboard.press('Escape')
await page.locator('input[placeholder*="Name"]').first().fill(NAME); await page.waitForTimeout(1500)
await page.locator('tbody tr', { hasText: NAME }).first().click(); await page.waitForTimeout(3000)
await page.locator('nav.dms-toolbar-scroll button', { hasText: 'Activity' }).first().click(); await page.waitForTimeout(1000)
await page.locator('button:has(.lucide-layout-grid)').first().click(); await page.waitForTimeout(1200)
console.log('status:', await page.locator('[data-testid=ownership-status]').innerText().catch(() => 'none'))
await page.locator('[role=dialog]').screenshot({ path: path.join(OUT, 'ownership-status.png') })
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
