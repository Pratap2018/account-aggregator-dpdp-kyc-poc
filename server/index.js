/**
 * server/index.js
 * ---------------------------------------------------------------------------
 * Express app for the Account Aggregator DPDP Selective Disclosure + ZK Age
 * Proof PoC. See ../README.md for the full architecture writeup, DPDP mapping,
 * and setup instructions — this file just wires the routes.
 *
 * Route map:
 *   GET  /                                static frontend (public/)
 *   POST /api/kyc/session                 starts a Hypersign KYC session, returns widget launch params
 *   POST /webhook/hypersign                Hypersign's (or, in demo mode, the simulated widget's) webhook
 *   GET  /api/consent                      list all consent records (AA dashboard "recent sessions")
 *   GET  /api/consent/:sessionId           one consent record (AA dashboard detail view)
 *   POST /api/consent/:sessionId/age-proof submit a client-computed ZK age-threshold proof (see server/zkAgeProofSim.js)
 *   POST /api/consent/:sessionId/withdraw  DPDP Section 6(4) consent withdrawal
 * ---------------------------------------------------------------------------
 */

require("dotenv").config();
const path = require("path");
const express = require("express");

const hypersign = require("./hypersignClient");
const consentStore = require("./consentStore");
const { buildAgeProofCredential } = require("./zkAgeProofSim");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

const PORT = process.env.PORT || 4242;

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hypersignMode: hypersign.MODE });
});

/**
 * Orchestrates the documented session-setup sequence (see hypersignClient.js
 * header comment) and returns exactly what the frontend needs to open the
 * widget popup: { sessionId, kycUserAccessToken, widgetUrl }.
 *
 * requestedCredentials in the request body mirrors the dashboard's own
 * per-attribute request configuration (hypersign.id/platform/selective-disclosure,
 * "Request only the information you need") — this backend never asks for more
 * than the flow declares it needs.
 */
app.post("/api/kyc/session", async (req, res) => {
  try {
    const userRef = req.body.userRef || `demo-user-${Date.now()}`;
    const email = req.body.email || "demo.user@example.com";
    const requestedCredentials = req.body.requestedCredentials || [
      "DocumentCredential:givenNames,surname,aadhaarLast4,panValid",
      "ProofOfAge:>=18",
    ];

    const { kycAccessToken, ssiAccessToken } = await hypersign.getAdminTokens();
    const { did } = await hypersign.getOrCreateUserDid({ userRef, ssiAccessToken });
    const { sessionId } = await hypersign.createSession({ kycAccessToken, requestedCredentials });
    const { jwt } = await hypersign.issueUserJwt({ did, email, ssiAccessToken });
    const { kycUserAccessToken } = await hypersign.exchangeForUserAccessToken({ jwt, kycAccessToken });

    // Matches the widget URL pattern published at hypersign.id/vs/signzy's code sample:
    // only sessionId + kycUserAccessToken travel to the client; admin secrets stay server-side.
    const widgetUrl = new URL(process.env.HYPERSIGN_WIDGET_URL || "https://verify.hypersign.id");
    widgetUrl.searchParams.set("sessionId", sessionId);
    widgetUrl.searchParams.set("kycUserAccessToken", kycUserAccessToken);

    res.json({
      sessionId,
      kycUserAccessToken,
      widgetUrl: widgetUrl.toString(),
      mode: hypersign.MODE,
      // demo-mode only: the frontend uses this to render a local mock widget
      // instead of opening the real (unreachable, in demo mode) verify.hypersign.id popup.
      demoWidgetUrl: hypersign.MODE === "demo" ? `/demo-widget.html?sessionId=${encodeURIComponent(sessionId)}` : null,
    });
  } catch (err) {
    console.error("[POST /api/kyc/session]", err);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Hypersign's documented webhook contract: POST { idToken, sessionId }, respond
 * 200 immediately, then asynchronously call the user-consent endpoint to learn
 * exactly what the user approved on the widget's consent screen — and ONLY
 * store that. See server/hypersignClient.js#fetchUserConsent.
 */
app.post("/webhook/hypersign", async (req, res) => {
  const { idToken, sessionId } = req.body || {};
  if (!idToken || !sessionId) {
    return res.status(400).json({ error: "idToken and sessionId are required" });
  }
  res.status(200).json({ received: true }); // ack immediately per documented contract

  try {
    const { kycAccessToken } = await hypersign.getAdminTokens();
    const consent = await hypersign.fetchUserConsent({ idToken, kycAccessToken });
    consentStore.recordConsent({ sessionId, credentials: consent.credentials });
    console.log(`[webhook] consent recorded for session ${sessionId}`);
  } catch (err) {
    console.error(`[webhook] failed to fetch/record consent for session ${sessionId}`, err);
  }
});

app.get("/api/consent", (_req, res) => {
  res.json(consentStore.listConsentRecords());
});

app.get("/api/consent/:sessionId", (req, res) => {
  const record = consentStore.getConsentRecord(req.params.sessionId);
  if (!record) return res.status(404).json({ error: "not found — has the webhook landed yet?" });
  res.json(record);
});

/**
 * Accepts a client-computed ZK age-threshold proof (see public/age-proof.js —
 * the raw date of birth is read and discarded in the browser and never reaches
 * this route). See server/zkAgeProofSim.js for exactly what is and isn't being
 * simulated here.
 */
app.post("/api/consent/:sessionId/age-proof", (req, res) => {
  try {
    const credential = buildAgeProofCredential(req.body);
    const record = consentStore.appendAgeProof(req.params.sessionId, credential);
    res.json(record);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/** DPDP Section 6(4): withdrawal, scoped to one purpose or the whole session. */
app.post("/api/consent/:sessionId/withdraw", (req, res) => {
  try {
    const record = consentStore.withdrawConsent(req.params.sessionId, { purpose: req.body?.purpose });
    res.json(record);
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

/**
 * Demo-mode only: stands in for Hypersign's real webhook call, fired by
 * public/demo-widget.html when the user clicks through the simulated capture
 * screen. In live mode this route is unused — Hypersign's own servers call
 * POST /webhook/hypersign directly.
 */
app.post("/api/demo/complete-widget", async (req, res) => {
  if (hypersign.MODE !== "demo") return res.status(400).json({ error: "only available in demo mode" });
  const { sessionId, credentials } = req.body || {};
  try {
    if (Array.isArray(credentials)) {
      hypersign.setDemoSelection(sessionId, credentials);
    }
    const webhookRes = await fetch(`http://localhost:${PORT}/webhook/hypersign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: `demo:${sessionId}:${Date.now()}`, sessionId }),
    });
    await webhookRes.json();
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n  Account Aggregator DPDP PoC running → http://localhost:${PORT}`);
  console.log(`  HYPERSIGN_MODE=${hypersign.MODE}${hypersign.MODE === "demo" ? " (no live Hypersign credentials required)" : ""}\n`);
});
