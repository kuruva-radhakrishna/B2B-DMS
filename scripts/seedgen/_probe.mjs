import { register } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const app = process.argv[2]
const srcRoot = path.join(ROOT, `apps/${app}/src`)
register('./loader.mjs', { parentURL: import.meta.url, data: { srcRoot, dbShim: path.join(ROOT, 'scripts/seedgen/plain-db.mjs') } })
globalThis.__SITE_KEY = app === 'registered-dms' ? 'investor' : 'prospect'
globalThis.__simNow = () => Date.now()
const { setState } = await import('./plain-db.mjs')
setState({ users: [], clients: [], calls: [], events: [], notes: [], tasks: [], wa: [], emails: [], activities: [], approvals: [], notifications: [], meetCache: [], meetInvites: [], settings: {}, seq: 1 })
const MT = await import(pathToFileURL(path.join(srcRoot, 'services/meetings.js')).href)
console.log(app, 'meetings.js loaded; exports:', Object.keys(MT).length, ['addToBulkMeet', 'registerPeople', 'applyCallMeetOutcome', 'sendMeetingLink', 'pullMeet', 'callMeetOptions'].map((k) => k + ':' + typeof MT[k]).join(' '))
