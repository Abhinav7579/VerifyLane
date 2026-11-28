# VendorCheck

VendorCheck is a local vendor onboarding workspace. Vendors submit company details and evidence, reviewers record what the evidence says, and the demo policy derives an approved, pending, or rejected decision with reasons and next steps.

## Run locally

Use Node.js 24 or newer and npm. Run these commands from the repository root.

```sh
npm ci
npm run setup
npm run migrate
npm run seed
npm run dev
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The setup command creates an ignored `.env` with three independently generated secrets and the local demo credentials below. It preserves an existing configuration. See `.env.example` for the settings. Keep the encryption key and its database together if you move the local data. To create a key manually, run `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` separately for each secret.

| Role | Email | Default demo password |
| --- | --- | --- |
| Vendor | `vendor@example.test` | `VendorDemo!2026` |
| Second vendor | `vendor-b@example.test` | `SecondVendor!2026` |
| Reviewer | `reviewer@example.test` | `ReviewerDemo!2026` |

For the bundled frontend and same-origin API, run the build followed by the local server.

```sh
npm run build
npm start
```

`npm run typecheck` checks the application and tests. `npm test` runs T01–T16 against isolated temporary databases and private upload directories with a controlled UTC clock. `npm run demo:reset -- --confirm` erases the default local `.data` directory, including any submissions and uploads, and reseeds it. Stop the server before resetting.

## Try a complete workflow

1. Sign in as the vendor and open **Juniper Paper Limited** (`VC-0106`). Version 1 is pending and asks for a tax certificate.
2. Choose **Edit submission**, upload `demo-fixtures/juniper-tax-correction.pdf` as a tax certificate, and resubmit.
3. Sign out and sign in as the reviewer. Open Juniper and select **Evidence**. Download each document and record its fields and a review reason. Use the legal entity name from the tax certificate as the **Legal name** on its evidence form. Version 2 approves after the third matching review.
4. Open **History** to see both versions, the original pending request, and the approval message. Version 1 retains its original documents.
5. Open **Harbor Closed Limited** (`VC-0199`) as reviewer. Its seeded registration evidence and simulated CLOSED observation support **Confirm closed company**. The rejected decision tells the vendor how to request reconsideration. A reasoned reviewer reopen creates a new pending version.

[Architecture and four edge-case walkthroughs](docs/architecture.md) lists the remaining seeded cases, corrective PDFs, and expected outcomes.

The app evaluates fictional registered companies under the `DEMO_CORPORATE_V1` policy. Reviewers enter evidence manually, registry evidence is simulated, notifications are in-app, and sessions end on server restart. PDFs and images are served as authorized downloads. SQLite and uploads are stored locally in `.data` by default.
