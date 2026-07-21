/**
 * hypersignClient.js
 * ---------------------------------------------------------------------------
 * A thin wrapper around Hypersign's documented ID-verification widget flow:
 *
 *   1. POST {KYC_SERVICE_URL}/api/v1/app/oauth        -> admin kycAccessToken / ssiAccessToken
 *   2. POST {SSI_SERVICE_URL}/api/v1/did/create        -> a DID for this end user (1:1 per user)
 *   3. POST {KYC_SERVICE_URL}/api/v2/session            -> sessionId for this verification attempt
 *   4. POST {SSI_SERVICE_URL}/api/v1/did/auth/issue-jwt -> a DID-signed JWT for the user
 *   5. POST {KYC_SERVICE_URL}/api/v2/auth/exchange      -> kycUserAccessToken (exchange the JWT)
 *   6. Webhook receiver gets { idToken, sessionId } and calls:
 *      GET {KYC_SERVICE_URL}/api/v1/e-kyc/verification/user-consent?idToken=...
 *      to fetch exactly what the user consented to disclose.
 *
 * This sequence is documented at:
 *   https://docs.hypersign.id/hypersign-id/tutorials/how-to-integrate-hypersign-id-widget-in-your-app
 *
 * DEMO_MODE:
 *   This repo ships with HYPERSIGN_MODE=demo by default (see ../.env.example) so the
 *   full flow can be clicked through with no live Hypersign account, no camera, and
 *   no real Aadhaar/PAN. Every function below returns a realistically-shaped mock
 *   instead of calling the network. Flip HYPERSIGN_MODE=live and fill in the five
 *   secrets from https://entity.dashboard.hypersign.id/#/studio/login (App Settings)
 *   to make this hit Hypersign's real APIs — no other code changes required, because
 *   the shape of every function's return value is identical in both modes.
 *
 * This file intentionally does NOT implement BBS+ / zero-knowledge proof generation —
 * that cryptography runs inside Hypersign's hosted widget and dashboard, not in
 * customer backend code. See server/zkAgeProofSim.js for why the age-proof piece of
 * this PoC is a clearly-labeled simulation rather than a reimplementation of that math.
 * ---------------------------------------------------------------------------
 */

const MODE = process.env.HYPERSIGN_MODE === "live" ? "live" : "demo";

/**
 * Demo mode only: lets public/demo-widget.html (the simulated widget popup)
 * record which credentials/attributes the user actually toggled on, keyed by
 * sessionId, so fetchUserConsent() below reflects real interactive choices
 * instead of always returning the same canned payload. In live mode this is
 * unused — the real fetchUserConsent() call reflects Hypersign's own widget.
 */
const demoSelections = new Map();
function setDemoSelection(sessionId, credentials) {
  demoSelections.set(sessionId, credentials);
}

const KYC_SERVICE_URL = process.env.HYPERSIGN_KYC_SERVICE_URL || "https://api.cavach.hypersign.id";
const SSI_SERVICE_URL = process.env.HYPERSIGN_SSI_SERVICE_URL || "https://api.entity.hypersign.id";

const SSI_API_SECRET = process.env.HYPERSIGN_SSI_API_SECRET || "";
const KYC_API_SECRET = process.env.HYPERSIGN_KYC_API_SECRET || "";
const ISSUER_DID = process.env.HYPERSIGN_ISSUER_DID || "";
const ISSUER_VERMETHOD_ID = process.env.HYPERSIGN_ISSUER_VERMETHOD_ID || "";

function assertLiveConfig() {
  const missing = [
    !SSI_API_SECRET && "HYPERSIGN_SSI_API_SECRET",
    !KYC_API_SECRET && "HYPERSIGN_KYC_API_SECRET",
    !ISSUER_DID && "HYPERSIGN_ISSUER_DID",
    !ISSUER_VERMETHOD_ID && "HYPERSIGN_ISSUER_VERMETHOD_ID",
  ].filter(Boolean);
  if (missing.length) {
    throw new Error(
      `HYPERSIGN_MODE=live but missing env vars: ${missing.join(", ")}. ` +
        `Get these from the Hypersign Dashboard (App Settings): https://entity.dashboard.hypersign.id/#/studio/login`,
    );
  }
}

async function jsonFetch(url, options) {
  const res = await fetch(url, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Hypersign API ${url} responded ${res.status}: ${JSON.stringify(body)}`);
  }
  return body;
}

/** Step 1 — administrative tokens for this tenant/app. */
async function getAdminTokens() {
  if (MODE === "demo") {
    return { kycAccessToken: "demo-kyc-access-token", ssiAccessToken: "demo-ssi-access-token" };
  }
  assertLiveConfig();
  const body = await jsonFetch(`${KYC_SERVICE_URL}/api/v1/app/oauth`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Api-Secret-Key": KYC_API_SECRET },
  });
  return { kycAccessToken: body.kycAccessToken, ssiAccessToken: body.ssiAccessToken || SSI_API_SECRET };
}

/**
 * Step 2 — create (or resolve) a DID for this end user.
 * Hypersign's docs are explicit that this must be a strict 1:1 mapping between a
 * user profile in your system and a single DID — don't mint a new DID per session.
 */
async function getOrCreateUserDid({ userRef, ssiAccessToken }) {
  if (MODE === "demo") {
    return { did: `did:hid:demo${Buffer.from(userRef).toString("hex").slice(0, 20)}` };
  }
  const body = await jsonFetch(`${SSI_SERVICE_URL}/api/v1/did/create`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ssiAccessToken}` },
    body: JSON.stringify({ userRef }),
  });
  return { did: body.did };
}

/** Step 3 — initialise a KYC verification session. */
async function createSession({ kycAccessToken, requestedCredentials }) {
  if (MODE === "demo") {
    return { sessionId: `demo-session-${Date.now()}` };
  }
  const body = await jsonFetch(`${KYC_SERVICE_URL}/api/v2/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-kyc-access-token": kycAccessToken },
    // requestedCredentials mirrors the dashboard's per-attribute request config described at
    // https://hypersign.id/platform/selective-disclosure ("Request only the information you need").
    body: JSON.stringify({ requestedCredentials }),
  });
  return { sessionId: body.sessionId };
}

/** Step 4 — a DID-signed JWT asserting who this user is. */
async function issueUserJwt({ did, email, ssiAccessToken }) {
  if (MODE === "demo") {
    return { jwt: `demo.jwt.${Buffer.from(`${did}:${email}`).toString("base64url")}` };
  }
  const body = await jsonFetch(`${SSI_SERVICE_URL}/api/v1/did/auth/issue-jwt`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${ssiAccessToken}` },
    body: JSON.stringify({ did, email }),
  });
  return { jwt: body.jwt };
}

/** Step 5 — exchange the DID JWT for a session-scoped kycUserAccessToken the widget needs. */
async function exchangeForUserAccessToken({ jwt, kycAccessToken }) {
  if (MODE === "demo") {
    return { kycUserAccessToken: `demo-user-token-${Buffer.from(jwt).toString("base64url").slice(0, 16)}` };
  }
  const body = await jsonFetch(`${KYC_SERVICE_URL}/api/v2/auth/exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-kyc-access-token": kycAccessToken },
    body: JSON.stringify({ jwt }),
  });
  return { kycUserAccessToken: body.kycServiceUserAccessToken };
}

/**
 * Step 6 — after the widget posts a webhook with { idToken, sessionId }, fetch what
 * the user actually consented to disclose. In demo mode this returns a payload shaped
 * like the consent screen documented at https://hypersign.id/platform/selective-disclosure:
 * a PersonhoodCredential, a DocumentCredential with only Given Names + Surname disclosed
 * (document number, gender, and the document image withheld), and a ProofOfAge threshold
 * result — matching Aadhaar (masked, offline-QR-style) + PAN document capture.
 */
async function fetchUserConsent({ idToken, kycAccessToken }) {
  if (MODE === "demo") {
    const sessionId = idToken.split(":")[1] || "demo-session";
    const interactive = demoSelections.get(sessionId);
    if (interactive) {
      return { sessionId, credentials: interactive };
    }
    return {
      sessionId,
      credentials: [
        { type: "PersonhoodCredential", disclosed: false, reason: "user declined this toggle" },
        {
          type: "DocumentCredential",
          disclosed: true,
          sourceDocuments: ["Aadhaar (Offline QR)", "PAN"],
          attributes: [
            { name: "givenNames", disclosed: true, value: "Asha" },
            { name: "surname", disclosed: true, value: "Verma" },
            { name: "documentNumber", disclosed: false, value: null },
            { name: "gender", disclosed: false, value: null },
            { name: "documentImage", disclosed: false, value: null },
            { name: "aadhaarLast4", disclosed: true, value: "8421" },
            { name: "panValid", disclosed: true, value: true },
          ],
        },
        {
          type: "ProofOfAge",
          disclosed: true,
          criteria: { attribute: "age", operator: ">=", value: 18, unit: "years" },
          result: true, // verifier receives pass/fail only — never the DOB
        },
      ],
    };
  }
  return jsonFetch(
    `${KYC_SERVICE_URL}/api/v1/e-kyc/verification/user-consent?idToken=${encodeURIComponent(idToken)}`,
    { headers: { "x-kyc-access-token": kycAccessToken } },
  );
}

module.exports = {
  MODE,
  setDemoSelection,
  getAdminTokens,
  getOrCreateUserDid,
  createSession,
  issueUserJwt,
  exchangeForUserAccessToken,
  fetchUserConsent,
};
