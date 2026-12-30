// node scripts/perf-probe.mjs [base] - times opening the website, one edit's save, and a second tab picking it up.
// Prints what crossed the network for /api/state (sizes as sent). Does not change business data: it sets settings.perfProbe.
import { chromium } from 'playwright-core'
import path from 'node:path'
import fs from 'node:fs'
import { ROOT } from '../services/lib/common.mjs'

const BASE = process.argv[2] || 'http://localhost:5175'
const tmp = path.join(ROOT, '.qa', 'run', 'tmp'); fs.mkdirSync(tmp, { recursive: true }); process.env.TEMP = tmp; process.env.TMP = tmp
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p))
const browser = await chromium.launch({ executablePath: EDGE, headless: true })
const ctx = await browser.newContext()
await ctx.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ type: 'longtask', buffered: true }) } catch {} })
let patchAt = 0
const net = []
ctx.on('requestfinished', async (req) => {
  const u = new URL(req.url()); if (!u.pathname.startsWith('/api/state')) return
  if (req.method() === 'PATCH' && !patchAt) patchAt = Date.now()
  const s = await req.sizes().catch(() => ({})); net.push(`${req.method()} ${u.pathname}${u.search} sent ${((s.requestBodySize || 0) / 1024).toFixed(1)} KB, received ${((s.responseBodySize || 0) / 1024).toFixed(1)} KB`)
})
const t0 = Date.now()
const a = await ctx.newPage()
await a.goto(BASE + '/#/login', { timeout: 180000 }); await a.waitForSelector('input[autocomplete=username]', { timeout: 180000 })
const tLogin = Date.now()
await a.fill('input[autocomplete=username]', 'MHF500001'); await a.click('button[type=submit]')
await a.waitForURL((u) => !u.hash.includes('login'), { timeout: 180000 })
await a.waitForSelector('nav a', { timeout: 180000 })
const tReady = Date.now()
console.log(`login page shown after ${((tLogin - t0) / 1000).toFixed(1)} s; signed in and the app shown after ${((tReady - tLogin) / 1000).toFixed(1)} s more`)

const busy = async (p, label) => { const lt = await p.evaluate(() => { const now = performance.now(); return { now, lt: window.__lt } }); const sum = (from, to) => lt.lt.filter(([s]) => s >= from && s < to).reduce((a, [, d]) => a + d, 0); console.log(`  ${label}: main thread blocked ${(sum(0, 1e12) / 1000).toFixed(1)} s in total so far, ${(sum(lt.now - 10000, 1e12) / 1000).toFixed(1)} s in the last 10 s`) }
await busy(a, 'tab A at ready')
await a.waitForTimeout(15000); await busy(a, 'tab A 15 s after ready')
const b = await ctx.newPage()
await b.goto(BASE + '/'); await b.waitForSelector('nav a', { timeout: 180000 })
await a.waitForTimeout(4000); net.length = 0

const store = (p) => p.evaluate(() => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db') ? 1 : 0)
if (!(await store(a))) throw new Error('store "db" not found')
const mark = Date.now()
await a.evaluate((m) => { document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db').settings.perfProbe = m }, mark)
// wait until tab B sees the edit
await b.waitForFunction((m) => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('db').settings?.perfProbe === m, mark, { timeout: 60000, polling: 200 })
console.log(`edit saved by tab A after ${patchAt ? ((patchAt - mark) / 1000).toFixed(1) : '?'} s`)
console.log(`edit in tab A visible in tab B after ${((Date.now() - mark) / 1000).toFixed(1)} s`)
await a.waitForTimeout(1000)
console.log('network for /api/state during the edit:\n  ' + net.join('\n  '))
await browser.close()
