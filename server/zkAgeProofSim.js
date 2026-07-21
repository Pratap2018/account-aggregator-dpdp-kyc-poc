/**
 * zkAgeProofSim.js
 * ---------------------------------------------------------------------------
 * ⚠️  READ THIS BEFORE REUSING ANY OF THIS CODE.
 *
 * This file is a PEDAGOGICAL SIMULATION, not a cryptographic implementation of
 * a zero-knowledge proof. It exists to demonstrate the *data-flow contract* of
 * a ZK age-threshold proof — what crosses the wire and what never does — using
 * the exact field shape Hypersign's own product page documents for this
 * feature: attribute / operator / value / unit / pass-or-fail result.
 * See: https://hypersign.id/platform/selective-disclosure
 * ("Criteria for ProofOfAge" — Attribute: age, Operator: ≥, Value: 18, Unit:
 * years, "Verifier receives: pass / fail only").
 *
 * Where the real cryptography lives:
 *   Hypersign implements this with BBS+ signatures over W3C Verifiable
 *   Credentials, generated inside the hosted KYC widget / dashboard — not via
 *   a public "compute a ZK proof" REST endpoint that a customer backend calls
 *   directly. As of this writing, Hypersign's own supported-signature-suite
 *   documentation (https://docs.hypersign.id/core-concepts/specifications/
 *   supported-signature-algorithms) documents Ed25519Signature2020 and
 *   EcdsaSecp256k1Signature2019/2020-Recovery as the credential-signing
 *   suites; BBS+ selective disclosure and zero-knowledge threshold proofs are
 *   described on the product/platform page and dashboard as a Beta capability
 *   layered on the same Verifiable Credential model. Confirm current BBS+ /
 *   threshold-proof API availability directly with Hypersign
 *   (https://calendly.com/hypersign) before building this into production —
 *   don't take this simulation file as evidence of a specific public API
 *   contract.
 *
 * What this simulation DOES faithfully demonstrate, and why it's still useful:
 *   1. The date of birth is read once, in the browser (see public/age-proof.js),
 *      used locally to compute a boolean, and is NEVER included in the network
 *      request this server receives. That's the actual privacy property a ZK
 *      age-threshold proof is for — this file's job is to prove the contract
 *      shape, not the math.
 *   2. The server only ever stores/returns { attribute, operator, value, unit,
 *      result, proofDigest } — structurally identical to what the real
 *      Hypersign ProofOfAge credential exposes to a verifier.
 *   3. proofDigest is a SHA-256 commitment over a client-generated nonce, so a
 *      re-run of the same age comparison won't produce an identical digest
 *      that could be replayed or correlated across sessions — a *property* a
 *      real ZK proof also has, achieved here by a much simpler mechanism than
 *      BBS+ actually uses.
 * ---------------------------------------------------------------------------
 */

const crypto = require("crypto");

const SUPPORTED_OPERATORS = new Set([">=", ">", "<=", "<", "=="]);

/**
 * Validates and normalises a client-submitted proof claim into the same
 * credential shape used elsewhere in this PoC (see hypersignClient.js's demo
 * fetchUserConsent() ProofOfAge entry) so the AA dashboard can render both
 * identically, regardless of whether the age proof came from the real widget
 * or from this simulation.
 */
function buildAgeProofCredential({ attribute, operator, value, unit, result, nonce }) {
  if (attribute !== "age") throw new Error(`Unsupported attribute "${attribute}" — this simulation only models age proofs`);
  if (!SUPPORTED_OPERATORS.has(operator)) throw new Error(`Unsupported operator "${operator}"`);
  if (typeof value !== "number") throw new Error("value must be a number (the threshold, e.g. 18)");
  if (typeof result !== "boolean") throw new Error("result must be a boolean — the server never sees the DOB, only the client-computed pass/fail");
  if (!nonce || typeof nonce !== "string") throw new Error("nonce is required (client-generated, prevents digest replay/correlation)");

  const digest = crypto.createHash("sha256").update(`${attribute}:${operator}:${value}:${unit}:${result}:${nonce}`).digest("hex");

  return {
    type: "ProofOfAge",
    disclosed: true,
    criteria: { attribute, operator, value, unit: unit || "years" },
    result,
    proofDigest: digest, // simulation of a ZK commitment — see file header. NOT real BBS+ output.
    generatedBy: "zkAgeProofSim (client-computed, server-validated shape only)",
  };
}

module.exports = { buildAgeProofCredential, SUPPORTED_OPERATORS };
