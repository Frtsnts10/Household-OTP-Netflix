const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const imapCrypto = require("../../imapCrypto");

const key = crypto.randomBytes(32).toString("base64");

test("round-trips and marks the value as encrypted", () => {
    const stored = imapCrypto.encrypt("app pässword:with:colons", key);
    assert.ok(imapCrypto.isEncrypted(stored));
    assert.ok(!stored.includes("pässword"));
    assert.equal(imapCrypto.decrypt(stored, key), "app pässword:with:colons");
});

test("uses a fresh IV each time", () => {
    assert.notEqual(imapCrypto.encrypt("same", key), imapCrypto.encrypt("same", key));
});

test("plain text is not treated as encrypted", () => {
    assert.ok(!imapCrypto.isEncrypted("hunter2"));
    assert.ok(!imapCrypto.isEncrypted(undefined));
});

test("rejects a wrong key and tampered ciphertext", () => {
    const stored = imapCrypto.encrypt("secret", key);
    assert.throws(() => imapCrypto.decrypt(stored, crypto.randomBytes(32).toString("base64")));
    const parts = stored.split(":");
    const ciphertext = Buffer.from(parts[4], "base64");
    ciphertext[0] ^= 1;
    parts[4] = ciphertext.toString("base64");
    assert.throws(() => imapCrypto.decrypt(parts.join(":"), key));
});

test("rejects a missing or wrong-length key", () => {
    assert.throws(() => imapCrypto.encrypt("x", ""), /not set/);
    assert.throws(() => imapCrypto.encrypt("x", Buffer.alloc(16).toString("base64")), /32 bytes/);
});
