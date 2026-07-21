/**
 * consentStore.js
 * ---------------------------------------------------------------------------
 * Stands in for "the Account Aggregator / FIU dashboard" in this PoC — i.e. the
 * business system downstream of Hypersign that would traditionally receive and
 * store KYC data. The entire point of this PoC is that this store never sees a
 * raw Aadhaar number, a raw PAN, a document image, or a date of birth. It only
 * ever holds what the user's consent screen actually approved for disclosure.
 *
 * This directly implements the DPDP obligations this PoC demonstrates:
 *  - Section 5 (Notice) + Section 6(1) (Consent limited to what's necessary):
 *      every stored attribute is individually flagged `disclosed: true/false`.
 *  - Section 6(4) (Withdrawal as easy as consent): withdrawConsent() below.
 *  - Section 8(7)-(8) (erasure on withdrawal/purpose completion): withdrawal
 *      redacts attribute values immediately, keeping only an audit stub.
 *  - Sections 11-13 (Data Principal rights: access, correction, erasure):
 *      getConsentRecord() is the same read path a "download my data" or
 *      "show me what you hold" request would use.
 *
 * Storage is a process-local in-memory Map for PoC simplicity. A real
 * deployment would replace this with a real database — the interface
 * (record shape, withdrawal semantics) is what matters here, not the storage
 * engine.
 * ---------------------------------------------------------------------------
 */

const crypto = require("crypto");

const AUDIT_SIGNING_SECRET = process.env.AUDIT_SIGNING_SECRET || "poc-local-signing-secret-do-not-use-in-prod";

/** @type {Map<string, ConsentRecord>} */
const records = new Map();

function signRecord(record) {
  // Simulates "the audit trail is the cryptography itself" (hypersign.id/platform/selective-disclosure).
  // A production system would use the signed Verifiable Credential / consent receipt Hypersign issues,
  // not an HMAC — this is a stand-in so the PoC's audit trail is at least tamper-evident locally.
  const hmac = crypto.createHmac("sha256", AUDIT_SIGNING_SECRET);
  hmac.update(JSON.stringify({ sessionId: record.sessionId, credentials: record.credentials, capturedAt: record.capturedAt }));
  return hmac.digest("hex");
}

function purposesFor(credentials) {
  // Purpose-based consent (DPDP Section 5/6(1)): each credential type maps to a
  // named purpose, captured and revocable independently — never one bundled checkbox.
  const purposeMap = {
    PersonhoodCredential: "sybil_resistance_check",
    DocumentCredential: "identity_verification",
    ProofOfAge: "age_eligibility_check",
  };
  return [...new Set(credentials.filter((c) => c.disclosed).map((c) => purposeMap[c.type] || "unspecified"))];
}

function recordConsent({ sessionId, credentials }) {
  const record = {
    sessionId,
    capturedAt: new Date().toISOString(),
    status: "active",
    purposes: purposesFor(credentials),
    credentials,
    withdrawnAt: null,
  };
  record.signature = signRecord(record);
  records.set(sessionId, record);
  return record;
}

function getConsentRecord(sessionId) {
  return records.get(sessionId) || null;
}

function listConsentRecords() {
  return [...records.values()].sort((a, b) => new Date(b.capturedAt) - new Date(a.capturedAt));
}

/**
 * Append a client-submitted zero-knowledge age-proof result onto an existing
 * session's record (see server/zkAgeProofSim.js — the raw date of birth used to
 * compute this never reaches this function or this store).
 */
function appendAgeProof(sessionId, ageProofCredential) {
  const record = records.get(sessionId);
  if (!record) throw new Error(`No consent record for session ${sessionId} — start KYC first`);
  record.credentials = record.credentials.filter((c) => c.type !== "ProofOfAge");
  record.credentials.push(ageProofCredential);
  record.purposes = purposesFor(record.credentials);
  record.capturedAt = new Date().toISOString();
  record.signature = signRecord(record);
  return record;
}

/**
 * DPDP Section 6(4): withdrawal must be as easy as giving consent, and Section
 * 8(7)-(8) expects the data to actually stop being usable, not just be flagged.
 * This redacts every previously-disclosed attribute value in place, leaving only
 * the fact that a value WAS disclosed and was later withdrawn — which is what an
 * audit trail needs, without retaining the PII itself.
 */
function withdrawConsent(sessionId, { purpose } = {}) {
  const record = records.get(sessionId);
  if (!record) throw new Error(`No consent record for session ${sessionId}`);

  record.credentials = record.credentials.map((cred) => {
    const purposeMap = { PersonhoodCredential: "sybil_resistance_check", DocumentCredential: "identity_verification", ProofOfAge: "age_eligibility_check" };
    const credPurpose = purposeMap[cred.type];
    if (purpose && credPurpose !== purpose) return cred; // scoped withdrawal: only this purpose

    if (cred.attributes) {
      return {
        ...cred,
        disclosed: false,
        attributes: cred.attributes.map((a) => (a.disclosed ? { ...a, disclosed: false, value: null, redactedAt: new Date().toISOString() } : a)),
      };
    }
    if ("result" in cred) {
      return { ...cred, disclosed: false, result: null, redactedAt: new Date().toISOString() };
    }
    return { ...cred, disclosed: false };
  });

  record.status = purpose ? `partially_withdrawn:${purpose}` : "withdrawn";
  record.withdrawnAt = new Date().toISOString();
  record.signature = signRecord(record);
  return record;
}

module.exports = { recordConsent, getConsentRecord, listConsentRecords, appendAgeProof, withdrawConsent };
