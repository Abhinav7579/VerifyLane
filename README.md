# VerifyLane

VerifyLane is a vendor onboarding workspace. Vendors submit company details and evidence, the app reads supported documents and flags exceptions for reviewers, and the demo policy derives an approved, pending, or rejected decision with reasons and next steps.

## Deploy this repository

1. **Render** � Create a Web Service from this repository. Choose root directory `backend`, language **Docker**, Dockerfile path `./Dockerfile`, and health check path `/healthz`. Use the free instance for a test deployment. The image includes Node and the Python PDF reader.
2. In Render's environment settings, copy the existing values of `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `ENCRYPTION_KEY`, `FINGERPRINT_KEY`, and `SESSION_SECRET` from your local backend configuration. The existing keys are required to read the imported data. Deploy, visit `https://<your-service>.onrender.com/healthz`, and check for `{"status":"ok"}`.
3. **Vercel** � Import the same repository. Choose root directory `frontend`, preset **Vite**, build command `npm run build`, and output directory `dist`. The frontend forwards `/api` to `https://verifylane.onrender.com` by default. To use another backend, update the API destination in frontend/vercel.json and redeploy.
4. Open the Vercel site and sign in with a private account. Production disables the built-in demo logins. To provision an account from your local backend connected to the same Supabase database, set `VERIFYLANE_MODE=private` and a unique `NEW_ACCOUNT_PASSWORD` in the terminal environment, then run `npm run account:create -- reviewer person@example.com` from `backend`. Use `vendor` for a vendor account.

The browser sends login, upload, and download requests to the frontend's `/api` path. Vercel forwards that path to Render, so the session cookie stays on the website's origin. Each folder has its own package manifest, lockfile and shared model files so it can also be deployed from a separate repository. When changing the API contract, update both copies of `shared`.

## Run locally

Use Node.js 24 or newer and npm. Run these commands from the repository root.

```sh
python -m pip install -r backend/requirements.txt
npm ci
npm run setup
npm run migrate
npm run dev
```

Open [http://127.0.0.1:5173](http://127.0.0.1:5173). The setup command creates an ignored `.env` with three independently generated secrets and the local demo credentials below. It preserves an existing configuration. For a new local demo database, run `npm run seed`. See `backend/.env.example` for the settings. Keep the encryption key and its database together if you move the local data. To create a key manually, run `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` separately for each secret.

| Role | Email | Default demo password |
| --- | --- | --- |
| Vendor | `vendor@example.test` | `VendorDemo!2026` |
| Second vendor | `vendor-b@example.test` | `SecondVendor!2026` |
| Reviewer | `reviewer@example.test` | `ReviewerDemo!2026` |

The local UI runs on port 5173 and proxies API requests to the backend on port 4173.

`npm run typecheck` checks the application and tests. `npm test` runs T01–T16 against isolated temporary databases and private upload directories with a controlled UTC clock. `npm run demo:reset -- --confirm` erases the default local `.data` directory, including any submissions and uploads, and reseeds it. Stop the server before resetting.

## Try a complete workflow

1. Sign in as the vendor and open **Juniper Paper Limited** (`VC-0106`). Version 1 is pending and asks for a tax certificate.
2. Choose **Edit submission**, upload `backend/demo-fixtures/juniper-tax-correction.pdf` as a tax certificate, and resubmit.
3. Check the decision. Matching registration, tax, and bank PDFs approve automatically when all policy checks pass.
4. Open **History** to see both versions, the original pending request, and the approval message. Version 1 retains its original documents.
5. Open **Harbor Closed Limited** (`VC-0199`) as reviewer. Its seeded registration evidence and simulated CLOSED observation support **Confirm closed company**. The rejected decision tells the vendor how to request reconsideration. A reasoned reviewer reopen creates a new pending version.

[Architecture and four edge-case walkthroughs](docs/architecture.md) lists the remaining seeded cases, corrective PDFs, and expected outcomes.

The app evaluates fictional registered companies under the `DEMO_CORPORATE_V1` policy. Single-page text PDFs with a document heading and labeled fields are checked automatically. Scans, images and unfamiliar layouts require reviewer confirmation. Registry evidence is simulated, notifications are in-app, and sessions end on server restart. PDFs and images are served as authorized downloads. SQLite and uploads are stored locally in `.data` by default.

## Supabase persistence

Set `DATABASE_URL` (session pooler), `SUPABASE_URL` and `SUPABASE_SECRET_KEY` in the backend environment. Keep the existing `ENCRYPTION_KEY`, `FINGERPRINT_KEY` and `SESSION_SECRET` when moving records. Run `npm run migrate` to initialize the private `verifylane` schema and the private `verifylane-documents` bucket. With these settings the server reads and writes directly to Supabase. Python with PyMuPDF is required on the backend for automatic PDF checks.

For a one-time transfer of existing SQLite data, stop local writers and run `npm run import:local` against an empty destination. The import preserves the original database, copies accounts and case history, and verifies document hashes. For a fresh private installation, create vendor and reviewer accounts with `npm run account:create -- vendor|reviewer email` in private mode with `NEW_ACCOUNT_PASSWORD` supplied in the backend environment. Production disables the public demo accounts.
