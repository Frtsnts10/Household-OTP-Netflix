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

const v1Encrypt = (plain, rawKey) => {
    // The format written before key ids existed.
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", Buffer.from(rawKey, "base64"), iv);
    const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return "enc:v1:" + [iv, cipher.getAuthTag(), ciphertext].map(b => b.toString("base64")).join(":");
};

test("writes v2 with the current key's id", () => {
    const [current] = imapCrypto.parseKeys(key);
    const stored = imapCrypto.encrypt("x", key);
    assert.match(stored, new RegExp(`^enc:v2:${current.id}:`));
    assert.equal(current.id.length, 8);
});

test("rotation: the first key encrypts, every listed key decrypts", () => {
    const oldKey = crypto.randomBytes(32).toString("base64");
    const newKey = crypto.randomBytes(32).toString("base64");
    const underOld = imapCrypto.encrypt("pw", oldKey);
    const rotated = `${newKey},${oldKey}`;
    assert.equal(imapCrypto.decrypt(underOld, rotated), "pw");
    assert.ok(imapCrypto.needsRotation(underOld, rotated));
    const underNew = imapCrypto.encrypt("pw", rotated);
    assert.ok(!imapCrypto.needsRotation(underNew, rotated));
    assert.equal(imapCrypto.decrypt(underNew, newKey), "pw", "new key alone is enough afterwards");
    assert.throws(() => imapCrypto.decrypt(underOld, newKey), /No configured key with id/);
});

test("reads the v1 format with any listed key and marks it for re-encryption", () => {
    const oldKey = crypto.randomBytes(32).toString("base64");
    const newKey = crypto.randomBytes(32).toString("base64");
    const legacy = v1Encrypt("legacy-pw", oldKey);
    assert.ok(imapCrypto.isEncrypted(legacy));
    assert.equal(imapCrypto.decrypt(legacy, `${newKey},${oldKey}`), "legacy-pw");
    assert.ok(imapCrypto.needsRotation(legacy, oldKey));
    assert.throws(() => imapCrypto.decrypt(legacy, newKey), /No configured key decrypts/);
    assert.ok(imapCrypto.needsRotation("plain", newKey));
});
