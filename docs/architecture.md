# Architecture and rules

React and Vite render vendor and reviewer screens. The Express API owns authentication, authorization, validation, document delivery, decisions, and workflow transitions. Express sessions use bcrypt-verified accounts, HttpOnly SameSite cookies, and a required application header on mutations. The local server binds to loopback and serves the UI and API on the same origin.

SQLite persists drafts, immutable snapshots and attachment links, evidence reviews, typed actions, registry observations, evaluations, decisions, notifications, and audit events. Uploads use generated filenames outside the frontend asset directory. The API checks ownership and audits downloads. Structured drafts, snapshots, evidence, and evaluation data use AES-256-GCM. A separate HMAC key fingerprints normalized bank country, account, and routing. Bank identifiers are masked in ordinary responses. Files rely on private local storage and operating-system access permissions.

Each update checks the expected version and revision. The SQLite write transaction serializes mutations and reevaluates reuse, expiry, and version state before approval. Active evidence and reviewer actions are specific to a submitted version. Typed confirmations bind to the evidence entries and applicable registry observation, legal identity, account tuple, and holder. Idempotency keys protect explicit operations, and equivalent decision and message content are deduplicated. A canonical case that already owns an approved registration must retain that legal identity, so onboarding a different legal entity requires a separate case.

## Demo policy

| Item | Demo value |
| --- | --- |
| Entity and jurisdiction | `registered_company`, `DEMO` |
| Registration | `REG-` followed by 6 digits |
| Tax | `DEMO_TAX`, `TAX-` followed by 8 digits |
| Account and routing | `ACCT-` with 10 digits, `ROUTE-` with 4 digits |
| Required evidence | Company registration, tax certificate, bank proof |
| Conditional evidence | Trading-name link or shared-account authorization |

Identifiers are normalized for Unicode, outer whitespace, and case. Company names additionally tolerate cosmetic punctuation and repeated spaces while preserving company suffixes. Comparisons require reviewed evidence. Expiry is inclusive through the named UTC date. Missing, contradictory, unreadable, expired, or out-of-policy data creates pending checks. A simulated CLOSED observation requires reviewer confirmation against matching registration identity for rejection. Approval requires every mandatory check to pass or be outside its applicability.

## Four edge cases

| Case | Starting point | Resolution and expected outcome |
| --- | --- | --- |
| EC-01 · `VC-0101` Northstar | Northstar Supplies is a distinct trading name. The legal and banking evidence matches Northstar Trading Limited. | Upload `northstar-trading-link.pdf` and resubmit. Review all linked evidence and confirm the trading-name link. The version approves. |
| EC-02 · `VC-0102` Meadow | The tax number format and value pass, but the certificate identifies Cedar Office Limited, `REG-000999`. | Replace the tax certificate with `meadow-matching-tax.pdf`, resubmit and review. Entity consistency then passes. |
| EC-03 · `VC-1103` Ridge and `VC-0104` Alder | The second Ridge case shares the registration and banking details of `VC-0103`. Alder, a different entity, uses the same bank tuple. | Verify and link the duplicate Ridge case to the existing vendor. For Alder, upload `alder-account-authorization.pdf`, resubmit, review the exact tuple and holder, and authorize the shared account. Each can approve once the other mandatory checks pass. The vendor sees a request for authorization without other vendors' details. |
| EC-04 · `VC-0105` Brookline | Version 1 is missing tax evidence. Version 2 adds `brookline-tax-correction.pdf` and changes the account to `ACCT-0000000205` while retaining the old proof. | Review version 2. Bank consistency stays pending. Attempting to apply a version 1 review returns HTTP 409. Replace the proof with `brookline-new-bank.pdf` in a third version and review the evidence. Approval applies to version 3, and versions 1 and 2 remain readable. |

## Other seeded cases

- Clearfield (`VC-0100`) is approved. Juniper (`VC-0106`) needs a tax certificate. Harbor (`VC-0199`) awaits closed-company confirmation.
- Willow (`VC-0107`) is pending while the registry is unavailable. To demonstrate recovery, run `npm run demo:registry -- REG-000107 ACTIVE`, then select **Retry verification** as reviewer.
- Elm (`VC-0108`) needs replacement bank proof. The replacement fixture is `elm-replacement-bank.pdf`.
