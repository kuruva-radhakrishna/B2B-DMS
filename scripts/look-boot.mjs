import { chromium } from 'playwright-core'
import fs from 'node:fs'
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const b = await chromium.launch({ executablePath: EDGE, headless: true }); const pg = await b.newPage()
pg.on('pageerror', (e) => console.log('PAGEERROR', String(e.stack || e).slice(0, 800))); pg.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(m.type(), m.text().slice(0, 400)) })
await pg.goto((process.argv[2] || 'http://127.0.0.1:5175') + '/#/login'); await pg.waitForTimeout(20000)
console.log('body:', (await pg.locator('body').innerText()).slice(0, 300)); await b.close()