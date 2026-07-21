# Where an Account Aggregator license ends and DPDP's identity-consent obligations begin

This is a condensed, code-linked companion to [the full treatment on the Hypersign blog](https://hypersign.id/resources/blog/account-aggregator-license-dpdp-kyc-consent-gap). Read that post for the complete legal citations and Q&A; this page exists to connect each obligation directly to where this repo demonstrates it.

## What an AA license covers, by design

The [RBI (NBFC – Account Aggregator) Directions](https://www.rbi.org.in/Scripts/BS_ViewMasDirections.aspx?id=10598) restrict a registered NBFC-AA to a narrow, defined scope: moving "financial information" — bank deposits, mutual fund and pension holdings, insurance policies, GST and tax data — between a Financial Information Provider and a Financial Information User, with a consent artifact the AA itself issues and logs. Paragraph 6 of the Directions explicitly bars an NBFC-AA from doing "any business other than the business of account aggregator." The AA is architecturally "data-blind" — it moves encrypted financial data without being able to read it.

That's real, purpose-built consent infrastructure. It's also, by regulatory design, scoped to financial data only.

## What it doesn't cover — and what DPDP regulates anyway

Nothing in an AA license's scope touches:

- PAN verification and name-match
- Aadhaar eKYC (OTP-based or Offline Paperless)
- Biometric liveness and face match at onboarding
- Video KYC, document capture, sanctions/PEP screening

DPDP applies to all of that identity data in full — it doesn't grant an exemption because a separate, RBI-regulated framework already solved consent for the financial-data half of the same onboarding session.

## The mapping, linked to this repo's code

| DPDP obligation on the identity-data half | What closes it | Demonstrated in this repo |
|---|---|---|
| Purpose-specific notice and consent before KYC data is collected ([§5](https://www.indiacode.nic.in/show-data?abv=CEN&actid=AC_CEN_45_0_00003_2023-22_1763464807080&orderno=5&orgactid=AC_CEN_45_0_00003_2023-22_1763464807080&sectionId=101271&sectionno=5&statehandle=123456789%2F1362), [§6(1)](https://indiankanoon.org/doc/15072321/)) | A separate, revocable toggle per purpose, presented before the check runs | [`public/demo-widget.html`](../public/demo-widget.html) consent screen |
| Data minimization — not collecting more than the purpose requires | Attribute-level disclosure; selective disclosure returns only the requested fact | [`server/hypersignClient.js`](../server/hypersignClient.js) `fetchUserConsent()` |
| Retention with an expiry, not just RBI's five-/ten-year floor ([§8(7)–(8)](https://www.indiacode.nic.in/show-data?abv=CEN&statehandle=123456789/1362&actid=AC_CEN_45_0_00003_2023-22_1763464807080&sectionId=101274&sectionno=8&orderno=8&orgactid=AC_CEN_45_0_00003_2023-22_1763464807080)) | Redaction on withdrawal, with an audit stub, not indefinite retention by default | [`server/consentStore.js`](../server/consentStore.js) `withdrawConsent()` |
| Access, correction, and withdrawal answered on demand ([§6(4)](https://indiankanoon.org/doc/80701001/), [§11–13](https://indiankanoon.org/doc/80701001/)) | A dashboard where consent is reviewed and withdrawn directly | [`public/app.js`](../public/app.js) withdraw flow; `GET /api/consent/:sessionId` |
| Data-sharing between systems without the processor reading what it moves | Verification data travels as a credential/proof, not a document copy | [`public/app.js`](../public/app.js) `runAgeProof()` — DOB never transmitted |
| Aadhaar masking and in-India processing (UIDAI, layered on top of DPDP) | Aadhaar returned masked to last 4 digits | [`server/hypersignClient.js`](../server/hypersignClient.js) demo payload `aadhaarLast4` |

## What this repo is not claiming

This PoC — and Hypersign itself — is not a Financial Information User integration point, doesn't touch bank or GST data, and is not positioned as a DPDP-registered Consent Manager (the role [§6(7)–(9)](https://indiankanoon.org/doc/15072321/) of the DPDP Act defines, with registration mechanics under the [DPDP Rules 2025](https://www.meity.gov.in/documents/act-and-policies/digital-personal-data-protection-rules-2025-gDOxUjMtQWa), Rule 4 and First Schedule). Your AA integration keeps doing exactly what it does today. This closes the adjacent gap it was never scoped to touch.

For the full legal citations, a Q&A on fit ("when is this not the right fit yet"), and the broader compliance picture beyond just the AA seam, read the complete post: [Your Account Aggregator License Meets DPDP for Financial Data Consent. It Was Never Built for KYC Consent.](https://hypersign.id/resources/blog/account-aggregator-license-dpdp-kyc-consent-gap)
