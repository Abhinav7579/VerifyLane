import { randomUUID } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { loadConfig } from './config.js'
import { Store } from './store.js'

const config = loadConfig()
const [role,emailInput] = process.argv.slice(2)
const email = emailInput?.trim().toLowerCase()
const password = process.env.NEW_ACCOUNT_PASSWORD??''
if (!config.privateMode || !['vendor','reviewer'].includes(role) || !z.email().safeParse(email).success) {
  throw new Error('In private mode, use npm run account:create -- vendor|reviewer email')
}
if (password.length<16 || Buffer.byteLength(password)>72 ||
    ['VendorDemo!2026','SecondVendor!2026','ReviewerDemo!2026'].includes(password)) {
  throw new Error('Supply a unique NEW_ACCOUNT_PASSWORD of at least 16 characters and at most 72 bytes.')
}
const store = await Store.connect(config)
try {
  await store.run('INSERT INTO users (id,email,role,password_hash,created_at) VALUES (?,?,?,?,?)',
    randomUUID(),email!,role,bcrypt.hashSync(password,12),store.now())
  console.log('Private account created.')
} finally {
  await store.close()
}
