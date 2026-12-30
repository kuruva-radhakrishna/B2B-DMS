import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'
const OUT = path.join(ROOT, '..', '.tmp', 'look')
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const errors = []
async function site(BASE, list) {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto(BASE + '/#/login', { timeout: 300000 }); await page.waitForSelector('input[autocomplete=username]', { timeout: 300000 })
  await page.fill('input[autocomplete=username]', 'MHF500001'); await page.click('button[type=submit]'); await page.waitForSelector('nav a', { timeout: 300000 })
  await page.goto(BASE + '/#' + list); await page.waitForTimeout(5000); await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  await page.locator('tbody tr').first().click(); await page.waitForTimeout(2500)
  let shot = false
  for (let i = 0; i < 12; i++) {
    const tabs = await page.locator('nav.dms-toolbar-scroll button').allInnerTexts()
    const hasM = tabs.includes('Meeting Activity'), hasL = tabs.includes('Learning')
    console.log(BASE.slice(-4), page.url().split('/record/')[1]?.split('?')[0], '| Meeting Activity:', hasM, '| Learning:', hasL)
    if (hasM && !shot) {
      await page.locator('nav.dms-toolbar-scroll button', { hasText: 'Meeting Activity' }).click(); await page.waitForTimeout(1500)
      const one = await page.locator('[data-testid=meeting-tab-one]').innerText(), many = await page.locator('[data-testid=meeting-tab-many]').innerText()
      console.log('   sub-tabs:', one.replace(/\n/g, ' '), '/', many.replace(/\n/g, ' '))
      await page.screenshot({ path: path.join(OUT, `meet-act-${BASE.slice(-4)}-a.png`) })
      await page.locator('[data-testid=meeting-tab-many]').click(); await page.waitForTimeout(600)
      await page.screenshot({ path: path.join(OUT, `meet-act-${BASE.slice(-4)}-b.png`) }); shot = true
    }
    await page.locator('[data-testid=record-next]').click(); await page.waitForTimeout(1800)
  }
  if (BASE.endsWith('5176')) {
    await page.locator('nav.dms-toolbar-scroll button', { hasText: 'Activity' }).first().click(); await page.waitForTimeout(1000)
    await page.locator('button:has(.lucide-layout-grid)').first().click(); await page.waitForTimeout(1200)
    console.log('ownership status:', (await page.locator('[data-testid=ownership-status]').innerText().catch(() => 'none')).replace(/\n/g, ' '))
    await page.screenshot({ path: path.join(OUT, 'ownership-status.png') })
  }
}
await site('http://127.0.0.1:5175', '/prospects')
await site('http://127.0.0.1:5176', '/investors')
console.log('errors:', errors.length ? errors.join('\n') : 'none')
await browser.close()
