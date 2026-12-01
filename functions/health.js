// Inbox sync health, stored on each householdotp_emails document:
//   lastSyncAt, lastSyncStatus ("ok" | "auth_error" | "connection_error"),
//   lastErrorMessage (sanitized), consecutiveFailures.
const { FieldValue, Timestamp } = require("firebase-admin/firestore");

// After this many authentication failures in a row the inbox is paused, so the
// provider does not lock the account for repeated bad logins.
const AUTH_FAILURE_LIMIT = 5;
// While paused, one login attempt is still made per hour, in case the user fixed
// the app password at the provider without updating it here.
const PAUSED_RETRY_MS = 60 * 60 * 1000;
const MAX_MESSAGE_LENGTH = 200;

function classifyError(err) {
    return err && err.authenticationFailed ? "auth_error" : "connection_error";
}

// Error text safe to store and show: secrets removed, whitespace collapsed, truncated.
function sanitizeMessage(message, secrets = []) {
    let text = String(message || "Unknown error");
    for (const secret of secrets) {
        if (secret) text = text.split(secret).join("***");
    }
    text = text.replace(/\s+/g, " ").trim();
    return text.length > MAX_MESSAGE_LENGTH ? text.slice(0, MAX_MESSAGE_LENGTH - 1) + "…" : text;
}

function isPaused(health) {
    return health.lastSyncStatus === "auth_error" && (health.consecutiveFailures || 0) >= AUTH_FAILURE_LIMIT;
}

// Whether to skip this inbox now (paused, and its last attempt was under an hour ago).
function shouldSkip(health, now = Date.now()) {
    if (!isPaused(health)) return false;
    const last = health.lastSyncAt ? health.lastSyncAt.toMillis() : 0;
    return now - last < PAUSED_RETRY_MS;
}

// Firestore update for a sync result: { status: "ok" } or { status, message }.
function healthUpdate(result, now = Date.now()) {
    if (result.status === "ok") {
        return { lastSyncAt: Timestamp.fromMillis(now), lastSyncStatus: "ok", lastErrorMessage: null, consecutiveFailures: 0 };
    }
    return {
        lastSyncAt: Timestamp.fromMillis(now),
        lastSyncStatus: result.status,
        lastErrorMessage: result.message,
        consecutiveFailures: FieldValue.increment(1),
    };
}

module.exports = { AUTH_FAILURE_LIMIT, PAUSED_RETRY_MS, classifyError, sanitizeMessage, isPaused, shouldSkip, healthUpdate };
