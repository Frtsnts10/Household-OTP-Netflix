import { test, before } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { db, call, clearFirestore, register, login, BASE, Timestamp } from "./helpers.mjs";

const speakeasy = createRequire(import.meta.url)("speakeasy");
let A, B, emailA, emailB, otpA, otpB;

before(async () => {
    await clearFirestore();
    A = await register("alice");
    B = await register("bob");
    // POST /api/emails needs a real IMAP server, so bound emails are seeded directly.
    emailA = await db.collection("householdotp_emails").add({ user_id: A, email: "a@x.com", password: "imap-pass-A", imap_host: "imap.x.com", imap_port: 993 });
    emailB = await db.collection("householdotp_emails").add({ user_id: B, email: "b@x.com", password: "imap-pass-B", imap_host: "imap.x.com", imap_port: 993 });
    const ago = s => Timestamp.fromMillis(Date.now() - s * 1000);
    const later = Timestamp.fromMillis(Date.now() + 3600e3);
    otpA = await db.collection("netflix_otps").add({ receiver_email: "a@x.com", category: "Login", otp_code: "1111", received_at: ago(60), is_read: false, expiresAt: later });
    await db.collection("netflix_otps").add({ receiver_email: "a@x.com", category: "Household", otp_code: "2222", received_at: ago(10), is_read: false, expiresAt: later });
    await db.collection("netflix_otps").add({ receiver_email: "a@x.com", category: "Login", otp_code: "EXPIRED", received_at: ago(5), is_read: false, expiresAt: ago(1) });
    otpB = await db.collection("netflix_otps").add({ receiver_email: "b@x.com", category: "Login", otp_code: "9999", received_at: ago(5), is_read: false, expiresAt: later });
});

test("register always creates role user and validates input", async () => {
    const res = await call("/api/users/register", { method: "POST", body: { username: "mallory", password: "secret1", role: "admin" } });
    assert.equal((await db.collection("householdotp_users").doc(res.json.userId).get()).data().role, "user");
    assert.equal((await call("/api/users/register", { method: "POST", body: { username: "x", password: "12" } })).status, 400);
    assert.equal((await call("/api/users/register", { method: "POST", body: { username: "alice", password: "secret9" } })).status, 400);
});

test("signed-out requests are blocked", async () => {
    for (const path of ["/api/emails", "/api/otps"]) {
        assert.ok([307, 401].includes((await call(path)).status), path);
    }
});

test("emails: own only, no passwords, no cross-user delete", async () => {
    const res = await call("/api/emails", { as: A });
    assert.deepEqual(res.json.data.map(e => e.email), ["a@x.com"]);
    assert.ok(!JSON.stringify(res.json).includes("imap-pass"));
    assert.deepEqual((await call(`/api/emails?userId=${B}`, { as: A })).json.data.map(e => e.email), ["a@x.com"]);
    assert.equal((await call(`/api/emails/${emailB.id}`, { as: A, method: "DELETE" })).status, 404);
    assert.ok((await emailB.get()).exists);
});

test("otps: own only, newest first, category filter, expired hidden", async () => {
    const all = await call("/api/otps", { as: A });
    assert.deepEqual(all.json.data.map(o => o.otp_code), ["2222", "1111"]);
    assert.ok(!("expiresAt" in all.json.data[0]), "raw Timestamp not returned");
    assert.ok(Date.parse(all.json.data[0].expires_at) > Date.now());
    assert.deepEqual((await call("/api/otps?category=Login", { as: A })).json.data.map(o => o.otp_code), ["1111"]);
});

test("otps/read: owner only", async () => {
    assert.equal((await call("/api/otps/read", { as: A, method: "POST", body: { id: otpB.id } })).status, 404);
    assert.equal((await otpB.get()).data().is_read, false);
    assert.equal((await call("/api/otps/read", { as: A, method: "POST", body: { id: otpA.id } })).status, 200);
    assert.equal((await otpA.get()).data().is_read, true);
});

test("users: own profile only, unique username, preferences as a list", async () => {
    assert.equal((await call(`/api/users/${B}`, { as: A, method: "PUT", body: { username: "hacked" } })).status, 403);
    assert.equal((await call(`/api/users/${A}`, { as: A, method: "PUT", body: { username: "bob" } })).status, 400);
    assert.equal((await call(`/api/users/${A}`, { as: A, method: "PUT", body: { username: "alice2", preferences: ["Semua", "Login"] } })).status, 200);
    const stored = (await db.collection("householdotp_users").doc(A).get()).data();
    assert.equal(stored.username, "alice2");
    assert.equal(stored.preferences, '["Semua","Login"]');
    assert.equal((await call(`/api/users/${B}/preferences`, { as: A })).status, 403);
    assert.deepEqual((await call(`/api/users/${A}/preferences`, { as: A })).json.preferences, ["Semua", "Login"]);
});

test("2FA: generate, reject wrong code, verify, refuse regenerate", async () => {
    const gen = await call("/api/users/2fa/generate", { as: B, method: "POST" });
    assert.ok(gen.json.qr_code.startsWith("data:image/png"));
    const token = speakeasy.totp({ secret: gen.json.secret, encoding: "base32" });
    assert.equal((await call("/api/users/2fa/verify", { as: B, method: "POST", body: { token: token === "000000" ? "111111" : "000000" } })).status, 400);
    assert.equal((await call("/api/users/2fa/verify", { as: B, method: "POST", body: { token } })).status, 200);
    assert.equal((await db.collection("householdotp_users").doc(B).get()).data().two_factor_enabled, true);
    assert.equal((await call("/api/users/2fa/generate", { as: B, method: "POST" })).status, 409);
});

test("real login: session carries preferences as a list and reads own OTPs", async () => {
    const { result, cookie } = await login("alice2", "secret1");
    assert.equal(result, "OK");
    const session = await (await fetch(BASE + "/api/auth/session", { headers: { cookie } })).json();
    assert.equal(session.user.id, A);
    assert.deepEqual(session.user.preferences, ["Semua", "Login"]);
    const otps = await (await fetch(BASE + "/api/otps", { headers: { cookie } })).json();
    assert.equal(otps.data.length, 2);
});

test("emails: owner can delete own email", async () => {
    assert.equal((await call(`/api/emails/${emailA.id}`, { as: A, method: "DELETE" })).status, 200);
    assert.ok(!(await emailA.get()).exists);
});

test("emails: sync health is returned, paused after 5 auth failures", async () => {
    const id = await register("healthy");
    const at = Timestamp.fromMillis(Date.now() - 60e3);
    await db.collection("householdotp_emails").add({ user_id: id, email: "ok@x.com", password: "x", lastSyncStatus: "ok", lastSyncAt: at, consecutiveFailures: 0 });
    await db.collection("householdotp_emails").add({ user_id: id, email: "bad@x.com", password: "x", lastSyncStatus: "auth_error", lastSyncAt: at, consecutiveFailures: 5, lastErrorMessage: "Invalid credentials" });
    await db.collection("householdotp_emails").add({ user_id: id, email: "new@x.com", password: "x" });
    const byEmail = Object.fromEntries((await call("/api/emails", { as: id })).json.data.map(e => [e.email, e]));
    assert.equal(byEmail["ok@x.com"].syncStatus, "ok");
    assert.equal(byEmail["ok@x.com"].lastSyncAt, at.toDate().toISOString());
    assert.equal(byEmail["bad@x.com"].syncStatus, "auth_error");
    assert.equal(byEmail["bad@x.com"].paused, true);
    assert.equal(byEmail["bad@x.com"].lastErrorMessage, "Invalid credentials");
    assert.equal(byEmail["new@x.com"].syncStatus, "pending");
    assert.equal(byEmail["new@x.com"].paused, false);
});

test("emails: updating the app password is owner-only and checked by IMAP login", async () => {
    const owner = await register("pwowner");
    const other = await register("pwother");
    // Port 1 on localhost refuses connections at once, standing in for a wrong password.
    const doc = await db.collection("householdotp_emails").add({ user_id: owner, email: "u@x.com", password: "old", imap_host: "127.0.0.1", imap_port: 1, lastSyncStatus: "auth_error", consecutiveFailures: 5 });
    assert.equal((await call(`/api/emails/${doc.id}`, { as: other, method: "PUT", body: { password: "new" } })).status, 404);
    assert.equal((await call(`/api/emails/${doc.id}`, { as: owner, method: "PUT", body: { password: " " } })).status, 400);
    const failed = await call(`/api/emails/${doc.id}`, { as: owner, method: "PUT", body: { password: "new" } });
    assert.equal(failed.status, 400);
    assert.match(failed.json.error, /Gagal login ke server email/);
    const stored = (await doc.get()).data();
    assert.equal(stored.password, "old", "nothing saved when the login check fails");
    assert.equal(stored.consecutiveFailures, 5);
});
