const { test, before, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { emulator, clearFirestore, installFakeImap } = require("./helpers");

const skip = !emulator && "needs the Firestore emulator";
const KEY = crypto.randomBytes(32).toString("base64");
process.env.IMAP_ENCRYPTION_KEY = KEY;

const netflixMail = (uid, subject, body) => ({ uid, from: "Netflix <info@account.netflix.com>", subject, body });
const mailboxes = {
    "home@x.com": [netflixMail(101, "Your sign-in code", "Your code is 4321"), { uid: 102, from: "friend@example.com", subject: "hi", body: "123456" }],
    "legacy-plain@x.com": [netflixMail(201, "Kode akses sementara", "https://netflix.com/travel/verify?t=1")],
    "badpass@x.com": { loginError: "[AUTHENTICATIONFAILED] Invalid credentials for pw-bad" },
    "down@x.com": { connectError: "connect ETIMEDOUT 10.0.0.1:993" },
};
const calls = installFakeImap(mailboxes);
let fn, imapCrypto, db;

before(() => {
    if (skip) return;
    fn = require("../../index");
    imapCrypto = require("../../imapCrypto");
    db = require("firebase-admin/firestore").getFirestore();
});

beforeEach(async () => {
    if (skip) return;
    await clearFirestore();
    calls.logins.length = 0;
    calls.flagged.length = 0;
});

test("saves Netflix OTPs once per inbox, with expiry, and marks only them seen", { skip }, async () => {
    await db.collection("householdotp_emails").add({ user_id: "u1", email: "home@x.com", password: imapCrypto.encrypt("pw", KEY) });
    await db.collection("householdotp_emails").add({ user_id: "u2", email: "home@x.com", password: imapCrypto.encrypt("pw", KEY) });
    await fn.checkEmails.run({});
    await fn.checkEmails.run({});

    const otps = (await db.collection("netflix_otps").get()).docs.map(d => d.data());
    assert.equal(otps.length, 1, "same inbox bound twice and checked twice still gives one OTP");
    assert.equal(otps[0].otp_code, "4321");
    assert.equal(otps[0].category, "Login");
    assert.equal(otps[0].service, "netflix");
    const ttl = otps[0].expiresAt.toMillis() - Date.now();
    assert.ok(ttl > 23.9 * 3600e3 && ttl <= 24 * 3600e3, `expiresAt about 24h ahead, got ${ttl}`);
    assert.deepEqual(calls.flagged.map(f => [f.range, f.options.uid]), [[[101], true], [[101], true]]);
});

test("decrypts passwords, encrypts old plaintext ones, skips undecryptable ones", { skip }, async () => {
    await db.collection("householdotp_emails").add({ email: "home@x.com", password: imapCrypto.encrypt("pw-home", KEY) });
    const plain = await db.collection("householdotp_emails").add({ email: "legacy-plain@x.com", password: "pw-plain" });
    await db.collection("householdotp_emails").add({ email: "bad@x.com", password: imapCrypto.encrypt("x", crypto.randomBytes(32).toString("base64")) });
    await fn.checkEmails.run({});

    const logins = Object.fromEntries(calls.logins.map(l => [l.user, l.pass]));
    assert.deepEqual(logins, { "home@x.com": "pw-home", "legacy-plain@x.com": "pw-plain" });
    const stored = (await plain.get()).data().password;
    assert.ok(imapCrypto.isEncrypted(stored));
    assert.equal(imapCrypto.decrypt(stored, KEY), "pw-plain");
    const household = (await db.collection("netflix_otps").where("receiver_email", "==", "legacy-plain@x.com").get()).docs[0].data();
    assert.equal(household.category, "Household");
    assert.equal(household.otp_code, "https://netflix.com/travel/verify?t=1");
});

test("does not read the retired email_accounts collection", { skip }, async () => {
    await db.collection("email_accounts").add({ user_id: "u1", email: "home@x.com", password: "pw" });
    await fn.checkEmails.run({});
    assert.equal(calls.logins.length, 0);
});

test("records sync health: ok, auth error with sanitized message, connection error", { skip }, async () => {
    const ok = await db.collection("householdotp_emails").add({ email: "home@x.com", password: imapCrypto.encrypt("pw", KEY), consecutiveFailures: 3 });
    const bad = await db.collection("householdotp_emails").add({ email: "badpass@x.com", password: imapCrypto.encrypt("pw-bad", KEY) });
    const down = await db.collection("householdotp_emails").add({ email: "down@x.com", password: imapCrypto.encrypt("pw", KEY) });
    await fn.checkEmails.run({});
    await fn.checkEmails.run({});

    const okData = (await ok.get()).data();
    assert.equal(okData.lastSyncStatus, "ok");
    assert.equal(okData.consecutiveFailures, 0, "a success resets the counter");
    assert.ok(okData.lastSyncAt);
    const badData = (await bad.get()).data();
    assert.equal(badData.lastSyncStatus, "auth_error");
    assert.equal(badData.consecutiveFailures, 2);
    assert.match(badData.lastErrorMessage, /AUTHENTICATIONFAILED/);
    assert.doesNotMatch(badData.lastErrorMessage, /pw-bad/, "password removed from the message");
    const downData = (await down.get()).data();
    assert.equal(downData.lastSyncStatus, "connection_error");
    assert.equal(downData.consecutiveFailures, 2);
});

test("pauses an inbox after 5 authentication failures, retries after an hour", { skip }, async () => {
    const { Timestamp } = require("firebase-admin/firestore");
    const bad = await db.collection("householdotp_emails").add({ email: "badpass@x.com", password: imapCrypto.encrypt("pw-bad", KEY) });
    for (let i = 0; i < 5; i++) await fn.checkEmails.run({});
    assert.equal(calls.logins.length, 5);
    await fn.checkEmails.run({});
    assert.equal(calls.logins.length, 5, "6th run skips the paused inbox");
    assert.equal((await bad.get()).data().consecutiveFailures, 5);

    await bad.update({ lastSyncAt: Timestamp.fromMillis(Date.now() - 61 * 60e3) });
    await fn.checkEmails.run({});
    assert.equal(calls.logins.length, 6, "retried once the hour has passed");
});

test("connection errors never pause an inbox", { skip }, async () => {
    await db.collection("householdotp_emails").add({ email: "down@x.com", password: imapCrypto.encrypt("pw", KEY), lastSyncStatus: "connection_error", consecutiveFailures: 20 });
    await fn.checkEmails.run({});
    assert.equal(calls.logins.length, 1);
});

// A Firestore-trigger event as the emulator would deliver it to syncNow.
const writeEvent = (userId, before, after) => ({
    params: { userId },
    data: { before: { data: () => before }, after: { data: () => after } },
});

test("syncNow checks only the requesting user's inboxes and marks the request done", { skip }, async () => {
    const { Timestamp } = require("firebase-admin/firestore");
    await db.collection("householdotp_emails").add({ user_id: "u1", email: "home@x.com", password: imapCrypto.encrypt("pw", KEY) });
    await db.collection("householdotp_emails").add({ user_id: "u2", email: "legacy-plain@x.com", password: imapCrypto.encrypt("pw", KEY) });
    const requestedAt = Timestamp.now();
    const request = db.collection("householdotp_sync_requests").doc("u1");
    await request.set({ requestedAt, status: "pending" });

    await fn.syncNow.run(writeEvent("u1", undefined, { requestedAt, status: "pending" }));
    assert.deepEqual(calls.logins.map(l => l.user), ["home@x.com"]);
    assert.equal((await db.collection("netflix_otps").where("receiver_email", "==", "home@x.com").get()).size, 1);
    const done = (await request.get()).data();
    assert.equal(done.status, "done");
    assert.ok(done.finishedAt);

    // The status update re-triggers the function with the same requestedAt: no new sync.
    await fn.syncNow.run(writeEvent("u1", { requestedAt, status: "pending" }, { requestedAt, status: "done" }));
    assert.equal(calls.logins.length, 1);
    // A deleted request does nothing either.
    await fn.syncNow.run(writeEvent("u1", { requestedAt }, undefined));
    assert.equal(calls.logins.length, 1);
});

test("sends new OTPs to Telegram for users who enabled that category", { skip }, async () => {
    const http = require("node:http");
    const received = [];
    const server = http.createServer((req, res) => {
        let body = "";
        req.on("data", c => { body += c; });
        req.on("end", () => {
            received.push({ path: req.url, body: JSON.parse(body) });
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ ok: true, result: {} }));
        });
    });
    await new Promise(r => server.listen(0, "127.0.0.1", r));
    process.env.TELEGRAM_API_BASE = `http://127.0.0.1:${server.address().port}`;
    try {
        const users = db.collection("householdotp_users");
        await users.doc("wantsLogin").set({ username: "a", telegram: { botToken: imapCrypto.encrypt("123:TOKEN", KEY), chatId: "555", categories: ["Login"] } });
        await users.doc("wantsHousehold").set({ username: "b", telegram: { botToken: imapCrypto.encrypt("999:OTHER", KEY), chatId: "777", categories: ["Household"] } });
        await users.doc("noTelegram").set({ username: "c" });
        for (const id of ["wantsLogin", "wantsHousehold", "noTelegram"]) {
            await db.collection("householdotp_emails").add({ user_id: id, email: "home@x.com", password: imapCrypto.encrypt("pw", KEY) });
        }
        await fn.checkEmails.run({});
        // home@x.com receives a Login code (see `mailboxes`): only wantsLogin is notified.
        assert.equal(received.length, 1);
        assert.equal(received[0].path, "/bot123:TOKEN/sendMessage", "token decrypted into the URL");
        assert.equal(received[0].body.chat_id, "555");
        assert.match(received[0].body.text, /Kode: 4321/);

        await fn.checkEmails.run({});
        assert.equal(received.length, 1, "a duplicate OTP is not sent again");
    } finally {
        delete process.env.TELEGRAM_API_BASE;
        server.close();
    }
});

test("a Telegram failure does not stop the OTP being saved", { skip }, async () => {
    process.env.TELEGRAM_API_BASE = "http://127.0.0.1:1";
    try {
        await db.collection("householdotp_users").doc("broken").set({ telegram: { botToken: imapCrypto.encrypt("1:X", KEY), chatId: "1", categories: ["Login"] } });
        await db.collection("householdotp_emails").add({ user_id: "broken", email: "home@x.com", password: imapCrypto.encrypt("pw", KEY) });
        await fn.checkEmails.run({});
        assert.equal((await db.collection("netflix_otps").get()).size, 1);
    } finally {
        delete process.env.TELEGRAM_API_BASE;
    }
});

test("the function re-encrypts passwords under an older key as it reads them", { skip }, async () => {
    const oldKey = crypto.randomBytes(32).toString("base64");
    const doc = await db.collection("householdotp_emails").add({ email: "home@x.com", password: imapCrypto.encrypt("pw-old", oldKey) });
    const previous = process.env.IMAP_ENCRYPTION_KEY;
    process.env.IMAP_ENCRYPTION_KEY = `${KEY},${oldKey}`;
    try {
        await fn.checkEmails.run({});
    } finally {
        process.env.IMAP_ENCRYPTION_KEY = previous;
    }
    assert.deepEqual(calls.logins.map(l => l.pass), ["pw-old"]);
    const stored = (await doc.get()).data().password;
    assert.ok(!imapCrypto.needsRotation(stored, KEY));
    assert.equal(imapCrypto.decrypt(stored, KEY), "pw-old");
});
