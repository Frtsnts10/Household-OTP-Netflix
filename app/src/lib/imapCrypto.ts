import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

// Secrets (IMAP passwords, Telegram bot tokens) are stored AES-256-GCM encrypted as
//   enc:v2:<keyId>:<iv>:<tag>:<ciphertext>   (keyId = first 8 hex chars of sha256(key))
// Values written before key rotation existed use enc:v1:<iv>:<tag>:<ciphertext>.
//
// IMAP_ENCRYPTION_KEY holds one key, or several separated by commas to rotate: the
// first encrypts, all of them decrypt. functions/imapCrypto.js implements the same
// format; keep the two in sync.
const V1 = "enc:v1:";
const V2 = "enc:v2:";

function getKeys(): { key: Buffer; id: string }[] {
    const raw = process.env.IMAP_ENCRYPTION_KEY;
    if (!raw) throw new Error("IMAP_ENCRYPTION_KEY is not set");
    return raw.split(",").map(part => part.trim()).filter(Boolean).map(part => {
        const key = Buffer.from(part, "base64");
        if (key.length !== 32) throw new Error("IMAP_ENCRYPTION_KEY must be 32 bytes, base64-encoded");
        return { key, id: createHash("sha256").update(key).digest("hex").slice(0, 8) };
    });
}

// Throws if the key is missing or invalid, so a secret is never stored unencrypted.
export function encryptImapPassword(plain: string): string {
    const [current] = getKeys();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", current.key, iv);
    const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return V2 + [current.id, ...[iv, cipher.getAuthTag(), ciphertext].map(b => b.toString("base64"))].join(":");
}

function decryptWith(key: Buffer, [iv, tag, ciphertext]: Buffer[]): string {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

export function decryptImapPassword(stored: string): string {
    const keys = getKeys();
    if (stored.startsWith(V2)) {
        const [id, ...parts] = stored.slice(V2.length).split(":");
        const match = keys.find(k => k.id === id);
        if (!match) throw new Error(`No configured key with id ${id}`);
        return decryptWith(match.key, parts.map(p => Buffer.from(p, "base64")));
    }
    if (stored.startsWith(V1)) {
        // v1 does not say which key it used: try each; GCM rejects the wrong ones.
        const parts = stored.slice(V1.length).split(":").map(p => Buffer.from(p, "base64"));
        for (const { key } of keys) {
            try { return decryptWith(key, parts); } catch { /* next key */ }
        }
        throw new Error("No configured key decrypts this value");
    }
    throw new Error("Value is not encrypted");
}
