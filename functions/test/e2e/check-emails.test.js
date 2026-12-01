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
};
const calls = installFakeImap(mailboxes);
let fn, imapCrypto, db;

before(() => {
    if (skip) return;
    fn = require("../../index");
    imapCrypto = require("../../imapCrypto");
    db = require("firebase-admin").firestore();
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
