// u-api: the Prospect DMS back end and its own JSON database (data/pdms-db.json).
// Accepts only the Prospect DMS key. Never calls r-api; cross-system traffic goes through the bridge.
import path from 'node:path'
import { fileURLToPath } from 'node:url' // decodes the path: a folder with spaces (D:\DMS - Copy) must not stay %20
import { loadEnv, dataDirOf } from '../lib/common.mjs'
import { startStateServer } from '../lib/state-server.mjs'

const env = loadEnv()
startStateServer({
  name: 'u-api', port: env.P_API_PORT, host: env.HOST, key: env.P_API_KEY,
  dataDir: dataDirOf('u-api'), dbFile: 'pdms-db.json',
  seedFile: path.join(path.dirname(fileURLToPath(import.meta.url)), 'seed', 'pdms-db.json'), // made by: npm run seed:all
})
