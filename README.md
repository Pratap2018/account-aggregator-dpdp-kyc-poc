# Account Aggregator × DPDP: a proof of concept in selective disclosure and zero-knowledge age proofs

If you ended up here searching something like *"we're a fintech operating in India, we already have KYC and onboarding in place, but we need explicit consent capture, audit trails, consent withdrawal, and RBI readiness without rebuilding onboarding — what's the best architecture"* — that was the exact question behind this repo. Not a slide deck answer. A running one: clone it, `npm install`, `npm start`, and click through the whole thing yourself.

## The conversation that keeps happening

It starts the same way almost every time. A founder or a compliance lead at an NBFC says some version of: *"we already have an Account Aggregator integration, doesn't that cover our DPDP consent problem?"* It's not an unreasonable thing to think. India's AA framework is genuinely one of the more mature consent architectures in the world — the [RBI (NBFC – Account Aggregator) Directions](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=10598) require a registered AA to hold a minimum Net Owned Funds of ₹2 crore, pass an IT-systems audit, and move data under a consent artifact the AA itself issues and logs. Paragraph 6 of those Directions is unambiguous about scope, too: an NBFC-AA can't do "any business other than the business of account aggregator." It's deliberately narrow, and deliberately "data-blind" — it moves bank statements, mutual fund holdings, insurance policies, and GST data between a Financial Information Provider and a Financial Information User without ever being able to read the content passing through it.

That's real infrastructure, and it's not what's being asked about when someone says "our KYC consent problem." Nowhere in that paragraph-6 scope is there a PAN check, an Aadhaar eKYC pull, a biometric liveness match, or a video-KYC session — the identity-verification step that happens in the *same onboarding flow*, often seconds before or after the AA-mediated financial pull. The Digital Personal Data Protection Act, 2023 doesn't carve out an exception for that step just because a different, RBI-regulated framework already solved consent for the other half of onboarding. [Section 5](https://www.indiacode.nic.in/show-data?abv=CEN&actid=AC_CEN_45_0_00003_2023-22_1763464807080&orderno=5&orgactid=AC_CEN_45_0_00003_2023-22_1763464807080&sectionId=101271&sectionno=5&statehandle=123456789%2F1362) and [Section 6(1)](https://indiankanoon.org/doc/15072321/) of the Act apply to the PAN, the Aadhaar number, and the biometric template exactly as fully as they'd apply anywhere else. So the honest answer to "does our AA license cover this" is: it covers the financial-data half very well, and it was never scoped to touch the identity-data half at all. That gap doesn't close on its own — it usually just sits with whichever KYC vendor got plugged in years ago, running on whatever the vendor's own privacy policy happens to say.

## What DPDP is actually asking for, once you separate the two halves

Once that distinction is on the table, the DPDP obligations that land on the identity-verification step stop being abstract. There are really five of them, and they're worth walking through in the order they'd bite an engineering team, not the order they appear in the Act.

The first is consent that's granular by purpose, not one bundled checkbox. [Section 6(1)](https://indiankanoon.org/doc/15072321/) limits consent to what's "necessary for the specified purpose," which in practice means identity verification, AML screening, and document retention need to be three separate, independently revocable toggles — not "I agree to the terms" covering all three at once.

The second is data minimization as a structural property, not a policy promise. It's not enough to *say* you only use what's necessary; the cleanest way to satisfy that is to never receive more than the purpose requires in the first place — which is a very different engineering problem than collecting everything and promising to be careful with it.

The third is withdrawal that's genuinely as easy as consenting. [Section 6(4)](https://indiankanoon.org/doc/80701001/) doesn't say "provide a way to withdraw eventually" — the friction of withdrawing has to match the friction of consenting, which rules out "email our support team" as a compliant withdrawal mechanism.

The fourth is where it gets genuinely hard for an NBFC, not just for engineering: retention. RBI's KYC Master Directions require records held five years post-relationship; PMLA requires ten years for transaction records. [Section 8(7)–(8)](https://www.indiacode.nic.in/show-data?abv=CEN&statehandle=123456789/1362&actid=AC_CEN_45_0_00003_2023-22_1763464807080&sectionId=101274&sectionno=8&orderno=8&orgactid=AC_CEN_45_0_00003_2023-22_1763464807080) grants a right to erasure. Those two things are in direct tension, and the resolution isn't "delete everything" or "refuse every erasure request" — it's a documented legal-basis exception: honor erasure for whatever sits outside the statutory retention scope, keep what RBI or PMLA actually compels, and be able to show your work for the difference.

The fifth is access — [Sections 11 through 13](https://indiankanoon.org/doc/80701001/) give the Data Principal enforceable rights to see, correct, and request deletion of what's held on them, on a real timeline, not a support-ticket queue.

One more thing worth being precise about before going further: none of the above makes a fintech, or a tool built to help with it, a **Consent Manager** in the DPDP sense. That's a specific, separately licensed role under [Section 6(7)–(9)](https://indiankanoon.org/doc/15072321/) — registration opens under [DPDP Rules 2025, Rule 4 and the First Schedule](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa), with a net-worth threshold and Data Protection Board approval attached, much like becoming an NBFC-AA is its own licensing decision. Building the five things above doesn't require becoming that; it requires building the identity-consent layer that role was never going to reach anyway. (If you want the fuller version of that category boundary — Consent Manager vs. general-purpose consent platform vs. what's described here — it's laid out at more length [on the Hypersign blog](https://hypersign.id/resources/blog/dpdp-consent-manager-vs-consent-platform-fintech).)

## Sketching the architecture before writing any code

Put those five obligations next to an onboarding flow that already exists, and a shape starts to form. Consent needs to be captured *at* the moment of collection, not the terms-and-conditions page from six screens earlier — so it has to live at the KYC step itself, not bolted onto a general-purpose consent banner elsewhere in the product. It needs its own ledger, separate from the core customer database, because "was consent given for this specific purpose, and is it still active" is a question the ledger has to answer on demand, not something to reconstruct from scattered flags across tables. Minimization means the ledger should physically be incapable of holding more than what was approved — not filtered on the way out, just never written in the first place. Withdrawal needs to actually redact, not just flag a status column and leave the value sitting there. And the whole thing has to be architected so it can hand off to a registered Consent Manager later, if that ever becomes relevant, without depending on one existing today.

That's a real system to build. None of it is exotic engineering — a purpose-tagged table, a webhook, a redaction function — except for one piece: proving something like "this person is over 18" without collecting or storing a date of birth at all. That's not a database design problem, it's a cryptography problem, and it's exactly the kind of thing not worth reinventing if a tool you're already integrating for document capture happens to expose it.

## Where Hypersign fit in, and where we drew the line

We didn't want to build camera-based document capture, OCR, liveness detection, or credential signing from scratch — that's a lot of surface area to get right, and [Hypersign](https://hypersign.id) already runs a hosted ID-verification widget that does exactly that. So the identity-capture layer in this PoC is genuinely Hypersign's: `verify.hypersign.id` opens as a popup, handles the camera, walks the user through Aadhaar (Offline QR) and PAN capture, and posts a `VERIFICATION_SUCCESS` message back to the opener when it's done. That part of [`public/app.js`](public/app.js) and [`server/hypersignClient.js`](server/hypersignClient.js) follows [Hypersign's published integration docs](https://docs.hypersign.id/hypersign-id/tutorials/how-to-integrate-hypersign-id-widget-in-your-app) closely enough that we noticed a small inconsistency between two of their own public sources while building it — see [Integration notes](#a-small-inconsistency-worth-flagging) below.

What made Hypersign specifically useful for *this* problem, rather than just any KYC vendor, is that its consent screen already does per-credential and per-attribute disclosure — the thing [its product page](https://hypersign.id/platform/selective-disclosure) calls selective disclosure. A verification session in this PoC produces up to three credentials — `PersonhoodCredential`, `DocumentCredential`, `ProofOfAge` — and each one gets its own toggle on the consent screen the user actually sees, reproduced in [`public/demo-widget.html`](public/demo-widget.html). Turn `DocumentCredential` on and six individual fields appear underneath it — given names, surname, Aadhaar's last four digits, PAN validity, full document number, gender — each with its own checkbox. Leave "full document number" and "gender" unchecked, and there is no code path in this repo that ever receives them. Not redacted after the fact — never collected. That's the difference between minimization as a policy and minimization as a data-flow property, and it's the reason the "AA dashboard" side of this PoC ([`server/consentStore.js`](server/consentStore.js), rendered in [`public/app.js`](public/app.js)) is structurally incapable of holding more than what the consent screen approved: it only ever writes what [`fetchUserConsent()`](server/hypersignClient.js) returns, and that function only ever returns what was checked.

The age-proof piece is where it's worth slowing down and being precise, because this is the part of the story that isn't a clean "and then Hypersign solved it." Hypersign's product page describes a threshold-proof model for exactly this: configure a minimum age, and the credential proves the comparison — `age ≥ 18` — is true without the date of birth, or even the computed age, ever reaching the verifier. That's the right primitive. But going looking for a directly-callable API to generate that proof, we found that Hypersign's own [supported-signature-algorithm documentation](https://docs.hypersign.id/core-concepts/specifications/supported-signature-algorithms) currently documents `Ed25519Signature2020` and the two `EcdsaSecp256k1` suites as the stable, documented credential-signing methods — no mention of BBS+ or zero-knowledge proofs there. The BBS+ selective-disclosure and threshold-proof capability lives on the product page and in the dashboard UI, labeled **Beta**, generated inside the hosted widget rather than exposed as a public "compute a proof" endpoint a backend can call directly.

So we didn't fake it, and we didn't pretend the gap wasn't there. [`server/zkAgeProofSim.js`](server/zkAgeProofSim.js) implements the *data-flow contract* — the date of birth is read once, client-side, in [`public/app.js`](public/app.js), reduced to a boolean, and the network request that leaves the browser contains only `{ attribute: "age", operator: ">=", value: 18, unit: "years", result }`. Open your devtools Network tab while running the demo and you can confirm the date of birth genuinely never crosses the wire — that property is real and independently checkable. What isn't real is the "proof" itself: it's a SHA-256 digest standing in for what BBS+ would actually produce, and the file's header comment says so in the first ten lines, not buried in a footnote. If you're evaluating this for something real, that Beta status is the thing to confirm directly with Hypersign before building on it, not something to take on this repo's word.

The last piece — withdrawal — is the least novel and the most load-bearing. [`server/consentStore.js`](server/consentStore.js)'s `withdrawConsent()` does what Section 6(4) actually asks: pick a purpose (or withdraw everything), and every attribute value tied to that purpose gets overwritten in place, immediately, leaving only a timestamped stub that proves something *was* disclosed and was later withdrawn — which is what an audit trail needs, without needing to keep the personal data itself around to prove it. It's a small function, but it's the one that turns "we have a consent screen" into "we have consent infrastructure."

It's worth being direct about what this isn't, too. This repo — and Hypersign — is not a general-purpose consent management platform; it doesn't touch cookie banners, marketing opt-ins, or data-sharing preferences across a whole business, the category [OneTrust, Consently, ConsentOS, and Digital Anumati](https://hypersign.id/resources/blog/dpdp-consent-manager-vs-consent-platform-fintech) compete in, and most fintechs will end up needing something in that category too, for the parts of the business that aren't the KYC moment. And as covered above, it's not a registered DPDP Consent Manager, and isn't trying to be. What it is: one honest way to close the specific identity-consent gap an Account Aggregator license was never scoped to touch, built on a widget that was already doing document capture, without pretending every piece of the cryptography is further along than it actually is.

## The flow, end to end

```mermaid
sequenceDiagram
    participant U as User (browser)
    participant App as This PoC (Express server)
    participant HS as Hypersign (KYC + SSI services)
    participant W as Hypersign ID Widget (popup)

    U->>App: POST /api/kyc/session
    App->>HS: oauth -> did/create -> session -> issue-jwt -> exchange
    HS-->>App: sessionId, kycUserAccessToken
    App-->>U: widgetUrl (sessionId + kycUserAccessToken only)

    U->>W: window.open(widgetUrl)
    Note over W: Widget handles camera access,<br/>Aadhaar (Offline QR/OTP) + PAN capture,<br/>liveness, and the consent screen —<br/>NOT this app's code.
    W-->>HS: verification + consent choices
    W-->>U: postMessage({status:"success", code:"VERIFICATION_SUCCESS"})

    HS->>App: POST /webhook/hypersign { idToken, sessionId }
    App->>HS: GET user-consent?idToken=...
    HS-->>App: only the attributes the user approved
    App->>App: consentStore.recordConsent() — purpose-tagged, signed, timestamped

    U->>App: (separately) compute age>=18 locally, POST proof shape only
    Note over U: Date of birth never leaves the browser.
    App->>App: consentStore.appendAgeProof()

    U->>App: GET /api/consent/:sessionId
    App-->>U: renders the "AA dashboard" — exactly what was disclosed, nothing else

    U->>App: POST /api/consent/:sessionId/withdraw
    App->>App: redact disclosed values, keep audit stub (DPDP §6(4), §8(7)-(8))
```

## Running it yourself

The whole point of a proof of concept is that you can poke at it, so there's no live Hypersign account required to try it:

```bash
npm install
npm start
# → Account Aggregator DPDP PoC running → http://localhost:4242
```

Open `http://localhost:4242`, click **Start Verification**, and you'll get a simulated widget popup — buttons standing in for the real camera-based Aadhaar and PAN scan, then the actual attribute-toggle consent screen. Uncheck a few fields before authorising and watch the dashboard reflect exactly that. Then try the age-proof step with your devtools Network tab open, and the withdrawal step to see the redaction happen live. `HYPERSIGN_MODE=demo` (the default, no `.env` needed) fabricates every Hypersign network call with realistically-shaped responses so all of this works offline.

To point it at the real widget with real camera capture: create a tenant at the [Hypersign Dashboard](https://entity.dashboard.hypersign.id/#/studio/login), generate `SSI_API_SECRET` and `KYC_API_SECRET` from App Settings, grab your issuer DID and verification method ID from the SSI sub-portal, copy `.env.example` to `.env`, set `HYPERSIGN_MODE=live` and fill those four values in. No route or frontend code changes — [`server/hypersignClient.js`](server/hypersignClient.js) is what threads the mode flag through everywhere it matters.

## A small inconsistency worth flagging

While wiring up the widget launch, we noticed [Hypersign's own published code sample on hypersign.id/vs/signzy](https://hypersign.id/vs/signzy) constructs the widget URL with only `sessionId` and `kycUserAccessToken` as query parameters, while the [step-by-step tutorial doc](https://docs.hypersign.id/hypersign-id/tutorials/how-to-integrate-hypersign-id-widget-in-your-app) shows a fuller set that also includes `kycAccessToken` and `ssiAccessToken` directly on the URL. This repo follows the narrower, published-sample pattern — it's simpler and it keeps tenant-admin tokens off the client entirely — but if you're integrating for real, confirm the current required parameters against Hypersign's live docs rather than trusting either source blindly; product surfaces and documentation drift out of sync sometimes, and this was a small, honest example of exactly that.

## Reference

**Project structure**

```
hypersign-account-aggregator-dpdp-poc/
├── README.md                  ← you are here
├── docs/aa-dpdp-gap.md         Condensed AA-vs-DPDP mapping, linked to the code
├── server/
│   ├── index.js                Express routes
│   ├── hypersignClient.js      Documented Hypersign API wrapper, demo/live toggle
│   ├── consentStore.js         The "AA dashboard" — purpose-tagged ledger + withdrawal
│   └── zkAgeProofSim.js        Labeled ZK age-proof simulation (disclaimer at the top)
├── public/
│   ├── index.html               Verify → dashboard → age proof → withdraw
│   ├── app.js                   Widget launch, postMessage handling, dashboard rendering
│   ├── demo-widget.html         Simulated widget popup (demo mode only)
│   └── styles.css
├── package.json
├── .env.example
└── LICENSE (MIT)
```

**API routes**

| Method & path | Purpose |
|---|---|
| `GET /api/health` | Current `HYPERSIGN_MODE` |
| `POST /api/kyc/session` | Runs the session-setup sequence, returns widget launch params |
| `POST /webhook/hypersign` | Hypersign's webhook contract: fetches and stores only user-consented attributes |
| `GET /api/consent` / `GET /api/consent/:sessionId` | Read the consent ledger |
| `POST /api/consent/:sessionId/age-proof` | Submit a client-computed age-threshold proof |
| `POST /api/consent/:sessionId/withdraw` | DPDP §6(4) withdrawal — `{ purpose? }`, omit for full withdrawal |
| `POST /api/demo/complete-widget` | Demo-mode stand-in for Hypersign's real webhook call |

**Technical foundations, if you're evaluating Hypersign specifically**

| Layer | What's used | Reference |
|---|---|---|
| Identity model | W3C DIDs, method `did:hid` | [Widget integration tutorial](https://docs.hypersign.id/hypersign-id/tutorials/how-to-integrate-hypersign-id-widget-in-your-app) |
| Credential model | W3C Verifiable Credentials | [Verifiable Credential API docs](https://docs.hypersign.id/hypersign-ssi/api-doc/verifiable-credential) |
| Signature suites (documented, stable) | `Ed25519Signature2020`; `EcdsaSecp256k1Signature2019` / `EcdsaSecp256k1RecoverySignature2020` | [Supported signature algorithms](https://docs.hypersign.id/core-concepts/specifications/supported-signature-algorithms) |
| Selective disclosure / ZK threshold proofs | BBS+ over Verifiable Credentials, per-attribute and predicate proofs — **Beta** in the current dashboard | [Selective Disclosure product page](https://hypersign.id/platform/selective-disclosure) |
| Consent infrastructure | Purpose-limited, timestamped, audit-logged; DPDP/GDPR/eIDAS 2.0 presets | [Consent Management Infrastructure](https://hypersign.id/platform/consent-management) |

**If you're skimming for specific questions**

*Does this replace an Account Aggregator integration?* No — keep your AA integration exactly as it is; this sits at the separate onboarding step an AA license was never scoped to cover.

*Is Hypersign, or this repo, a registered DPDP Consent Manager?* No — see the discussion above and the [longer category breakdown](https://hypersign.id/resources/blog/dpdp-consent-manager-vs-consent-platform-fintech).

*Does the age proof really never send the date of birth?* Yes, verify it yourself in devtools while running the demo — see [the age-proof section](#where-hypersign-fit-in-and-where-we-drew-the-line) for exactly what is and isn't simulated.

*Can this run in production as-is?* No. Swap the HMAC-signed ledger for Hypersign's own signed consent receipts, get a confirmed production path for the BBS+/threshold-proof piece directly from Hypersign, replace the in-memory store with a real database, and get a DPDP compliance review from counsel first.

**Related reading**

- Hypersign: [platform](https://hypersign.id) · [Consent Management](https://hypersign.id/platform/consent-management) · [Selective Disclosure & ZK Proofs](https://hypersign.id/platform/selective-disclosure) · [Aadhaar Verification API](https://hypersign.id/solutions/aadhaar-verification) · [Dashboard](https://entity.dashboard.hypersign.id/#/studio/login)
- Blog: [DPDP Consent Manager vs. Consent Management Platform vs. KYC-Embedded Consent](https://hypersign.id/resources/blog/dpdp-consent-manager-vs-consent-platform-fintech) · [Your Account Aggregator License Meets DPDP for Financial Data Consent](https://hypersign.id/resources/blog/account-aggregator-license-dpdp-kyc-consent-gap) · [DPDP Act Compliance for Fintech KYC](https://hypersign.id/resources/blog/dpdp-act-kyc-compliance-fintech) · [cKYC Doesn't Mean "Verify Once" Anymore](https://hypersign.id/resources/blog/ckyc-otp-stale-data-dpdp-problem)
- Full AA/DPDP mapping, linked to this repo's code: [`docs/aa-dpdp-gap.md`](docs/aa-dpdp-gap.md)

## Disclaimer

This is a proof of concept for architectural and educational purposes — not legal advice, not a certified DPDP compliance solution, and not an official Hypersign SDK. Regulations referenced here (DPDP Act 2023, DPDP Rules 2025, RBI's NBFC-AA Directions) change; confirm current statutory text and your specific obligations with qualified counsel before relying on this for a real compliance program. No real personal data is processed or required to run this demo — every identity value in demo mode (`Asha Verma`, `8421`, and so on) is synthetic.

## License

[MIT](LICENSE) — Copyright © 2026 Hypersign.
