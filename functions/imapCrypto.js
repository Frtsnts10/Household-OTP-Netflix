const crypto = require("crypto");

// Stored IMAP passwords look like "enc:v1:<iv>:<tag>:<ciphertext>" (base64 parts, AES-256-GCM).
// app/src/lib/imapCrypto.ts writes the same format; keep the two in sync.
const PREFIX = "enc:v1:";

function parseKey(raw) {
    if (!raw) throw new Error("IMAP_ENCRYPTION_KEY is not set");
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) throw new Error("IMAP_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    return key;
}

const isEncrypted = value => typeof value === "string" && value.startsWith(PREFIX);

function encrypt(plain, rawKey) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", parseKey(rawKey), iv);
    const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return PREFIX + [iv, cipher.getAuthTag(), ciphertext].map(b => b.toString("base64")).join(":");
}

function decrypt(stored, rawKey) {
    const [iv, tag, ciphertext] = stored.slice(PREFIX.length).split(":").map(p => Buffer.from(p, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", parseKey(rawKey), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

module.exports = { isEncrypted, encrypt, decrypt };
