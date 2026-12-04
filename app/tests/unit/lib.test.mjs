// Unit tests for server helpers that need no Firebase. Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { encryptImapPassword } from "../../src/lib/imapCrypto.ts";
import { parsePreferences } from "../../src/lib/preferences.ts";
import { errorMessage } from "../../src/lib/errors.ts";

// The Cloud Function decrypts what the app encrypts.
const functionsCrypto = createRequire(import.meta.url)("../../../functions/imapCrypto.js");

test("app-encrypted IMAP passwords decrypt in the Cloud Function", () => {
    const key = randomBytes(32).toString("base64");
    process.env.IMAP_ENCRYPTION_KEY = key;
    const stored = encryptImapPassword("app pässword:x");
    assert.ok(functionsCrypto.isEncrypted(stored));
    assert.equal(functionsCrypto.decrypt(stored, key), "app pässword:x");
});

test("the app refuses to encrypt without a valid key", () => {
    delete process.env.IMAP_ENCRYPTION_KEY;
    assert.throws(() => encryptImapPassword("x"), /not set/);
    process.env.IMAP_ENCRYPTION_KEY = Buffer.alloc(16).toString("base64");
    assert.throws(() => encryptImapPassword("x"), /32 bytes/);
});

test("parsePreferences accepts JSON strings and arrays", () => {
    assert.deepEqual(parsePreferences('["Semua","Login"]'), ["Semua", "Login"]);
    assert.deepEqual(parsePreferences(["Login", 3]), ["Login"]);
    assert.equal(parsePreferences("not json"), undefined);
    assert.equal(parsePreferences(undefined), undefined);
});

test("errorMessage handles non-Error values", () => {
    assert.equal(errorMessage(new Error("boom")), "boom");
    assert.equal(errorMessage("text"), "text");
});

test("app decrypts what it encrypts, and what the Cloud Function encrypts", async () => {
    const { decryptImapPassword } = await import("../../src/lib/imapCrypto.ts");
    const key = randomBytes(32).toString("base64");
    process.env.IMAP_ENCRYPTION_KEY = key;
    assert.equal(decryptImapPassword(encryptImapPassword("123:TOKEN")), "123:TOKEN");
    assert.equal(decryptImapPassword(functionsCrypto.encrypt("from-function", key)), "from-function");
    assert.throws(() => decryptImapPassword("plain"), /not encrypted/);
});

test("app and Cloud Function agree on rotated keys", async () => {
    const { decryptImapPassword } = await import("../../src/lib/imapCrypto.ts");
    const oldKey = randomBytes(32).toString("base64");
    const newKey = randomBytes(32).toString("base64");
    const underOld = functionsCrypto.encrypt("old-pw", oldKey);
    process.env.IMAP_ENCRYPTION_KEY = `${newKey},${oldKey}`;
    assert.equal(decryptImapPassword(underOld), "old-pw", "older listed key decrypts");
    const fresh = encryptImapPassword("new-pw");
    assert.ok(!functionsCrypto.needsRotation(fresh, `${newKey},${oldKey}`), "app writes with the first key");
    assert.equal(functionsCrypto.decrypt(fresh, newKey), "new-pw");
    process.env.IMAP_ENCRYPTION_KEY = newKey;
    assert.throws(() => decryptImapPassword(underOld), /No configured key with id/);
});

