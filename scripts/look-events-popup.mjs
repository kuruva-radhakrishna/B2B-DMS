// node scripts/look-teams.mjs [base] - Users list (team column, team filter) and Hierarchy legend, into .tmp/look.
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
await page.goto(BASE + '/#/events'); await page.waitForSelector('[data-testid=events-table] tbody tr', { timeout: 60000 }); await page.waitForTimeout(1000)
await page.locator('[data-testid=events-table] tbody tr').nth(2).click(); await page.waitForTimeout(1500)
console.log('url after click:', page.url(), '| record link:', await page.locator('[data-testid=event-open-record]').count(), '| download buttons:', await page.locator('.lucide-download, [data-testid=media-download], [data-testid=transcript-download]').count())
await page.screenshot({ path: path.join(OUT, 'events-popup.png') })
console.log('page errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()

