import { loadConfig } from './config.js'
import { identifier } from './rules.js'
import { Store } from './store.js'

const [, , registration, state] = process.argv
const number = identifier(registration)
if (!/^REG-[0-9]{6}$/.test(number)||!['ACTIVE','CLOSED','UNKNOWN','UNAVAILABLE'].includes(state)) {
  throw new Error('Usage: npm run demo:registry -- REG-000107 ACTIVE')
}
const store = new Store(loadConfig())
const result = store.run('UPDATE registry SET state=?,revision=revision+1 WHERE identity=?',state,`DEMO:${number}`)
store.db.close()
if (!result.changes) throw new Error('No seeded registry entry matches that registration number.')
console.log(`Demo registry observation updated for ${number}.`)
