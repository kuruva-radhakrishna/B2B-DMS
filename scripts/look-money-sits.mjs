// 30 Dec 2026: "Where the money sits" - each band's AUM must fit its range (count x band minimum .. count x band maximum).
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT } from '../services/lib/common.mjs'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
page.on('pageerror', (e) => console.log('PAGEERROR', e.stack?.slice(0, 800)))
const BASE = 'http://127.0.0.1:5176'
await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]'); await page.waitForSelector('nav a', { timeout: 300000 })
for (const id of process.argv.slice(2)) {
  await page.goto(BASE + `/#/record/${id}?tab=portfolio`); await page.waitForSelector('[data-testid=profile-size]', { timeout: 60000 })
  const sec = page.locator('[data-testid=profile-size]'); await sec.scrollIntoViewIfNeeded()
  console.log(`--- ${id}\n` + (await sec.innerText()).replace(/\n+/g, ' | '))
  await sec.screenshot({ path: path.join(ROOT, '..', '.tmp', 'look', `money-sits-${id}.png`) })
}
await browser.close()
