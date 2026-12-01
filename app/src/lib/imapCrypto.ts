import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

// Stored IMAP passwords look like "enc:v1:<iv>:<tag>:<ciphertext>" (base64 parts, AES-256-GCM).
// functions/imapCrypto.js reads the same format; keep the two in sync.
const PREFIX = "enc:v1:";

function getKey(): Buffer {
    const raw = process.env.IMAP_ENCRYPTION_KEY;
    if (!raw) throw new Error("IMAP_ENCRYPTION_KEY is not set");
    const key = Buffer.from(raw, "base64");
    if (key.length !== 32) throw new Error("IMAP_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
    return key;
}

// Throws if the key is missing or invalid, so a password is never stored unencrypted.
export function encryptImapPassword(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return PREFIX + [iv, cipher.getAuthTag(), ciphertext].map(b => b.toString("base64")).join(":");
}

export function decryptImapPassword(stored: string): string {
    if (!stored.startsWith(PREFIX)) throw new Error("Value is not encrypted");
    const [iv, tag, ciphertext] = stored.slice(PREFIX.length).split(":").map(part => Buffer.from(part, "base64"));
    const decipher = createDecipheriv("aes-256-gcm", getKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}
