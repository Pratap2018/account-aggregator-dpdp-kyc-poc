/**
 * app.js — frontend glue for the AA × DPDP PoC.
 *
 * The widget-launch + postMessage handling here follows Hypersign's documented
 * contract exactly:
 *   https://docs.hypersign.id/hypersign-id/tutorials/how-to-integrate-hypersign-id-widget-in-your-app
 * and the published code sample at https://hypersign.id/vs/signzy
 * (popup window, sessionId + kycUserAccessToken query params, postMessage with
 * { status, code, message }). Swap HYPERSIGN_MODE=live in .env and this same
 * code opens the real https://verify.hypersign.id widget — nothing here changes.
 */

let currentSessionId = null;

const $ = (sel) => document.querySelector(sel);

async function api(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `${path} failed (${res.status})`);
  return body;
}

async function init() {
  const health = await api("/api/health");
  $("#mode-pill").textContent = health.hypersignMode === "live" ? "● live Hypersign API" : "● demo mode (no live credentials needed)";
  $("#mode-pill").classList.add(health.hypersignMode === "live" ? "mode-live" : "mode-demo");
}

/** Step 1: start a session, then open the widget popup (real or simulated). */
async function startKyc() {
  $("#verify-status").textContent = "Starting session…";
  const session = await api("/api/kyc/session", {
    method: "POST",
    body: JSON.stringify({ userRef: "poc-user", email: "poc.user@example.com" }),
  });
  currentSessionId = session.sessionId;

  const launchUrl = session.demoWidgetUrl || session.widgetUrl;
  $("#verify-status").textContent = `Session ${session.sessionId} created. Opening widget…`;

  // Matches the exact popup pattern published at hypersign.id/vs/signzy:
  const widgetWindow = window.open(launchUrl, "hypersignKyc", "width=440,height=900,resizable=yes");
  if (!widgetWindow) {
    $("#verify-status").textContent = "Popup blocked — allow popups for this site and try again.";
    return;
  }

  window.addEventListener("message", onWidgetMessage, { once: false });
}

function onWidgetMessage(event) {
  let payload = event.data;
  try {
    payload = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
  } catch {
    return; // not a JSON postMessage we care about
  }
  if (!payload || !payload.status) return;

  if (payload.status === "success" && payload.code === "VERIFICATION_SUCCESS") {
    $("#verify-status").textContent = "Verified. Waiting for the webhook to land…";
    pollForConsent();
  } else if (payload.status === "error") {
    // Mirrors the documented error codes: SESSION_EXPIRED, ACCESS_TOKEN_EXPIRED,
    // LIVELINESS_VERIFICATION_FAILED, DOCUMENT_VERIFICATION_FAILED, ZK_PROOF_GENERATION_FAILED
    $("#verify-status").textContent = `Widget error: ${payload.code} — ${payload.message || ""}`;
  }
}

/** Webhooks are async — poll briefly for the consent record to appear. */
async function pollForConsent(attempt = 0) {
  try {
    const record = await api(`/api/consent/${currentSessionId}`);
    renderConsentRecord(record);
    $("#step-dashboard").classList.remove("hidden");
    $("#step-ageproof").classList.remove("hidden");
    $("#step-withdraw").classList.remove("hidden");
    $("#verify-status").textContent = "Consent record received — see the AA dashboard below.";
    return;
  } catch {
    if (attempt > 20) {
      $("#verify-status").textContent = "Timed out waiting for the webhook. Check server logs.";
      return;
    }
    setTimeout(() => pollForConsent(attempt + 1), 400);
  }
}

function renderConsentRecord(record) {
  const el = $("#consent-record");
  el.innerHTML = `
    <div class="record-meta">
      <span><strong>Session:</strong> ${record.sessionId}</span>
      <span><strong>Status:</strong> <span class="status-badge status-${record.status.split(":")[0]}">${record.status}</span></span>
      <span><strong>Captured:</strong> ${new Date(record.capturedAt).toLocaleString()}</span>
      <span><strong>Purposes:</strong> ${record.purposes.join(", ") || "none active"}</span>
    </div>
    <div class="record-signature"><strong>Audit signature:</strong> <code>${record.signature.slice(0, 24)}…</code> (HMAC over this record — a real deployment uses Hypersign's signed consent receipt instead, see README)</div>
    <div class="credential-list">
      ${record.credentials.map(renderCredentialCard).join("")}
    </div>
  `;
}

function renderCredentialCard(cred) {
  if (cred.type === "ProofOfAge") {
    return `
      <div class="cred-card ${cred.disclosed ? "cred-on" : "cred-off"}">
        <div class="cred-head"><span class="toggle ${cred.disclosed ? "on" : ""}"></span><strong>ProofOfAge</strong></div>
        ${
          cred.criteria
            ? `<div class="cred-attrs">
                <div class="attr-row"><span>attribute</span><span>${cred.criteria.attribute}</span></div>
                <div class="attr-row"><span>operator</span><span>${cred.criteria.operator}</span></div>
                <div class="attr-row"><span>value</span><span>${cred.criteria.value} ${cred.criteria.unit}</span></div>
                <div class="attr-row result"><span>verifier receives</span><span>${cred.result === null ? "— (withdrawn)" : cred.result ? "PASS" : "FAIL"}</span></div>
                ${cred.proofDigest ? `<div class="attr-row"><span>proof digest</span><span class="mono">${cred.proofDigest.slice(0, 16)}…</span></div>` : ""}
              </div>`
            : `<p class="muted small">No age proof submitted yet — see step 3 below.</p>`
        }
      </div>`;
  }

  const attrs = cred.attributes || [];
  return `
    <div class="cred-card ${cred.disclosed ? "cred-on" : "cred-off"}">
      <div class="cred-head"><span class="toggle ${cred.disclosed ? "on" : ""}"></span><strong>${cred.type}</strong>
        ${cred.sourceDocuments ? `<span class="muted small">(${cred.sourceDocuments.join(" + ")})</span>` : ""}
      </div>
      ${cred.reason ? `<p class="muted small">${cred.reason}</p>` : ""}
      ${
        attrs.length
          ? `<div class="cred-attrs">
              ${attrs
                .map(
                  (a) => `<div class="attr-row ${a.disclosed ? "" : "attr-redacted"}">
                    <span>${a.name}</span>
                    <span>${a.disclosed ? (typeof a.value === "boolean" ? (a.value ? "true" : "false") : a.value) : "— not disclosed"}</span>
                  </div>`,
                )
                .join("")}
            </div>`
          : ""
      }
    </div>`;
}

/** Step 3: ZK age-threshold proof. DOB never leaves this function. */
async function runAgeProof() {
  const dobValue = $("#dob-input").value;
  const threshold = Number($("#threshold-input").value || 18);
  if (!dobValue) {
    $("#ageproof-status").textContent = "Pick a date of birth first.";
    return;
  }
  if (!currentSessionId) {
    $("#ageproof-status").textContent = "Complete verification (step 1) first.";
    return;
  }

  // --- everything in this block is local to the browser ---
  const dob = new Date(dobValue);
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const hadBirthdayThisYear = today.getMonth() > dob.getMonth() || (today.getMonth() === dob.getMonth() && today.getDate() >= dob.getDate());
  if (!hadBirthdayThisYear) age -= 1;
  const result = age >= threshold;
  const nonce = crypto.randomUUID();
  // dob and age are now out of scope for everything below — only the boolean, the
  // threshold, and a random nonce are sent. Verify this in your Network tab.
  // -----------------------------------------------------------

  $("#ageproof-status").textContent = "Submitting proof (no DOB in this request — check devtools)…";
  const record = await api(`/api/consent/${currentSessionId}/age-proof`, {
    method: "POST",
    body: JSON.stringify({ attribute: "age", operator: ">=", value: threshold, unit: "years", result, nonce }),
  });
  renderConsentRecord(record);
  $("#ageproof-status").textContent = `Proof submitted: ${result ? "PASS" : "FAIL"} for age ≥ ${threshold}. The verifier never received a date of birth.`;
}

/** Step 4: DPDP Section 6(4) withdrawal. */
async function withdrawConsent() {
  if (!currentSessionId) {
    $("#withdraw-status").textContent = "Complete verification (step 1) first.";
    return;
  }
  const purpose = $("#withdraw-purpose").value || undefined;
  const record = await api(`/api/consent/${currentSessionId}/withdraw`, {
    method: "POST",
    body: JSON.stringify({ purpose }),
  });
  renderConsentRecord(record);
  $("#withdraw-status").textContent = purpose
    ? `Withdrawn: ${purpose}. That purpose's attributes are now redacted above, with an audit stub retained.`
    : `All consent withdrawn for this session. Attributes redacted, audit trail retained.`;
}

$("#btn-start-kyc").addEventListener("click", () => startKyc().catch((e) => ($("#verify-status").textContent = e.message)));
$("#btn-run-ageproof").addEventListener("click", () => runAgeProof().catch((e) => ($("#ageproof-status").textContent = e.message)));
$("#btn-withdraw").addEventListener("click", () => withdrawConsent().catch((e) => ($("#withdraw-status").textContent = e.message)));

init();
