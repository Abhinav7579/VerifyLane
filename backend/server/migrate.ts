import { loadConfig } from './config.js'
import { Store } from './store.js'

const store = await Store.connect(loadConfig())
await store.close()
console.log('Database migrations are current.')
