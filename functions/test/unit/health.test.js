const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Timestamp } = require("firebase-admin/firestore");
const health = require("../../health");

const ago = ms => Timestamp.fromMillis(Date.now() - ms);

test("classifies imapflow authentication errors", () => {
    assert.equal(health.classifyError(Object.assign(new Error("x"), { authenticationFailed: true })), "auth_error");
    assert.equal(health.classifyError(new Error("connect ETIMEDOUT")), "connection_error");
});

test("sanitizes messages: removes secrets, collapses whitespace, truncates", () => {
    assert.equal(health.sanitizeMessage("Invalid login for pw-123\n  please", ["pw-123"]), "Invalid login for *** please");
    assert.equal(health.sanitizeMessage("a\n\n  b", []), "a b");
    assert.equal(health.sanitizeMessage("x".repeat(500)).length, 200);
    assert.equal(health.sanitizeMessage(undefined), "Unknown error");
});

test("pauses only after repeated authentication failures, retrying hourly", () => {
    assert.ok(!health.shouldSkip({ lastSyncStatus: "auth_error", consecutiveFailures: 4, lastSyncAt: ago(1000) }));
    assert.ok(health.shouldSkip({ lastSyncStatus: "auth_error", consecutiveFailures: 5, lastSyncAt: ago(1000) }));
    assert.ok(!health.shouldSkip({ lastSyncStatus: "auth_error", consecutiveFailures: 5, lastSyncAt: ago(61 * 60e3) }));
    assert.ok(!health.shouldSkip({ lastSyncStatus: "connection_error", consecutiveFailures: 50, lastSyncAt: ago(1000) }));
    assert.ok(!health.shouldSkip({}));
});

test("builds the Firestore update for a result", () => {
    const ok = health.healthUpdate({ status: "ok" }, 1000);
    assert.equal(ok.lastSyncStatus, "ok");
    assert.equal(ok.consecutiveFailures, 0);
    assert.equal(ok.lastErrorMessage, null);
    assert.equal(ok.lastSyncAt.toMillis(), 1000);
    const failed = health.healthUpdate({ status: "auth_error", message: "bad" }, 2000);
    assert.equal(failed.lastSyncStatus, "auth_error");
    assert.equal(failed.lastErrorMessage, "bad");
    assert.equal(failed.lastSyncAt.toMillis(), 2000);
    assert.ok(failed.consecutiveFailures.isEqual(require("firebase-admin/firestore").FieldValue.increment(1)));
});
