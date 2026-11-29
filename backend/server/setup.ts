import { randomBytes } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'

if (existsSync('.env') || (existsSync('../dev.mjs') && existsSync('../.env'))) {
  console.log('Existing .env preserved.')
} else {
  const secret = () => randomBytes(32).toString('hex')
  writeFileSync('.env', [
    'PORT=4173','DATA_DIR=.data',`ENCRYPTION_KEY=${secret()}`,`FINGERPRINT_KEY=${secret()}`,
    `SESSION_SECRET=${secret()}`, 'VENDOR_PASSWORD=VendorDemo!2026',
    'VENDOR_B_PASSWORD=SecondVendor!2026','REVIEWER_PASSWORD=ReviewerDemo!2026',''
  ].join('\n'),{flag:'wx',mode:0o600})
  console.log('Created .env with separate random encryption, fingerprint and session secrets.')
}
