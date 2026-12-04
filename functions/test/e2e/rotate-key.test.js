const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { emulator, clearFirestore } = require("./helpers");

const skip = !emulator && "needs the Firestore emulator";
const OLD = crypto.randomBytes(32).toString("base64");
const NEW = crypto.randomBytes(32).toString("base64");
const script = path.join(__dirname, "../../scripts/rotate-key.js");
const run = (keys, ...args) => execFileSync("node", [script, ...args], { env: { ...process.env, IMAP_ENCRYPTION_KEY: keys }, encoding: "utf8" });
let db, imapCrypto;

before(async () => {
    if (skip) return;
    const { getApps, initializeApp } = require("firebase-admin/app");
    if (!getApps().length) initializeApp();
    db = require("firebase-admin/firestore").getFirestore();
    imapCrypto = require("../../imapCrypto");
    await clearFirestore();
});

test("re-encrypts IMAP passwords and Telegram tokens under the new key", { skip }, async () => {
    const email = await db.collection("householdotp_emails").add({ email: "a@x.com", password: imapCrypto.encrypt("imap-pw", OLD) });
    const plain = await db.collection("householdotp_emails").add({ email: "b@x.com", password: "plain-pw" });
    const user = await db.collection("householdotp_users").add({ username: "u", telegram: { botToken: imapCrypto.encrypt("1:TOK", OLD), chatId: "9", categories: ["Login"] } });
    await db.collection("householdotp_users").add({ username: "no-telegram" });

    const report = run(`${NEW},${OLD}`);
    assert.match(report, /householdotp_emails: 0 already current, 2 to re-encrypt, 0 undecryptable/);
    assert.match(report, /householdotp_users: 0 already current, 1 to re-encrypt/);
    assert.ok(!imapCrypto.needsRotation((await email.get()).data().password, OLD), "dry run changes nothing");

    run(`${NEW},${OLD}`, "--apply");
    for (const [ref, read, expected] of [
        [email, d => d.password, "imap-pw"],
        [plain, d => d.password, "plain-pw"],
        [user, d => d.telegram.botToken, "1:TOK"],
    ]) {
        const stored = read((await ref.get()).data());
        assert.equal(imapCrypto.decrypt(stored, NEW), expected, "readable with the new key alone");
    }
    assert.equal((await user.get()).data().telegram.chatId, "9", "other telegram fields kept");
    assert.match(run(`${NEW},${OLD}`), /householdotp_emails: 2 already current, 0 to re-encrypt/);
});

test("reports values no configured key can decrypt, with a failing exit code", { skip }, async () => {
    await clearFirestore();
    await db.collection("householdotp_emails").add({ email: "lost@x.com", password: imapCrypto.encrypt("x", crypto.randomBytes(32).toString("base64")) });
    assert.throws(() => run(NEW, "--apply"), err => /1 undecryptable/.test(err.stdout));
});
