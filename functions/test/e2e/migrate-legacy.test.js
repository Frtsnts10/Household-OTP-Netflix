const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { emulator, clearFirestore } = require("./helpers");

const skip = !emulator && "needs the Firestore emulator";
const KEY = crypto.randomBytes(32).toString("base64");
const script = path.join(__dirname, "../../scripts/migrate-legacy-data.js");
const run = (...args) => execFileSync("node", [script, ...args], { env: { ...process.env, IMAP_ENCRYPTION_KEY: KEY }, encoding: "utf8" });
let db, imapCrypto;

before(async () => {
    if (skip) return;
    const { getApps, initializeApp } = require("firebase-admin/app");
    if (!getApps().length) initializeApp();
    db = require("firebase-admin/firestore").getFirestore();
    imapCrypto = require("../../imapCrypto");
    await clearFirestore();
});

test("dry run, apply, idempotence and --delete-legacy", { skip }, async () => {
    const TS = require("firebase-admin/firestore").Timestamp;
    await db.collection("householdotp_emails").add({ user_id: "u1", email: "bound@x.com", password: "x" });
    await db.collection("email_accounts").add({ user_id: "u2", email: "legacy@x.com", password: "plain-legacy", imap_port: "993" });
    await db.collection("email_accounts").add({ user_id: "u1", email: "bound@x.com", password: "dup" });
    await db.collection("email_accounts").add({ email: "orphan@x.com", password: "o" });
    const receivedAt = Date.now() - 3 * 86400e3;
    const oldOtp = await db.collection("netflix_otps").add({ receiver_email: "bound@x.com", otp_code: "1", received_at: TS.fromMillis(receivedAt) });

    const report = run();
    assert.match(report, /1 to copy, 1 already bound, 1 without owner/);
    assert.match(report, /1 without expiresAt/);
    assert.equal((await oldOtp.get()).data().expiresAt, undefined, "dry run changes nothing");
    assert.equal((await db.collection("householdotp_emails").get()).size, 1);

    run("--apply");
    assert.equal((await oldOtp.get()).data().expiresAt.toMillis(), receivedAt + 86400e3);
    const copied = (await db.collection("householdotp_emails").where("email", "==", "legacy@x.com").get()).docs.map(d => d.data());
    assert.equal(copied.length, 1);
    assert.equal(copied[0].user_id, "u2");
    assert.equal(copied[0].imap_port, 993);
    assert.equal(imapCrypto.decrypt(copied[0].password, KEY), "plain-legacy");
    assert.equal((await db.collection("householdotp_emails").get()).size, 2, "bound and orphan accounts not copied");
    assert.equal((await db.collection("email_accounts").get()).size, 3, "legacy kept without --delete-legacy");

    run("--apply");
    assert.equal((await db.collection("householdotp_emails").get()).size, 2, "second run copies nothing");

    run("--apply", "--delete-legacy");
    assert.equal((await db.collection("email_accounts").get()).size, 0);
});
