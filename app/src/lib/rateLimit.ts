import { createHash } from "crypto";
import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";

// Fixed-window counters in Firestore. Each document carries `expiresAt`, so a
// Firestore TTL policy on auth_rate_limits.expiresAt removes old windows.
type Rule = { name: string; limit: number; windowMs: number };

export const RATE_LIMITS = {
    // Failed logins per IP + username.
    login: { name: "login", limit: 5, windowMs: 15 * 60 * 1000 },
    // Failed 2FA verifications per user.
    twoFactor: { name: "2fa", limit: 5, windowMs: 15 * 60 * 1000 },
    // Registrations per IP.
    register: { name: "register", limit: 3, windowMs: 60 * 60 * 1000 },
    // Wrong household invite codes per user.
    householdJoin: { name: "household_join", limit: 5, windowMs: 15 * 60 * 1000 },
} satisfies Record<string, Rule>;

const COLLECTION = "auth_rate_limits";

function docRef(rule: Rule, key: string) {
    // Hashed so IPs and usernames are not stored in readable form.
    const id = `${rule.name}_${createHash("sha256").update(key).digest("hex")}`;
    return adminDb.collection(COLLECTION).doc(id);
}

// Seconds until `key` may try again, or 0 if it is not blocked.
export async function getRetryAfter(rule: Rule, key: string): Promise<number> {
    const snap = await docRef(rule, key).get();
    const data = snap.data();
    if (!data || data.count < rule.limit) return 0;
    const resetAt = data.windowStart + rule.windowMs;
    return resetAt > Date.now() ? Math.ceil((resetAt - Date.now()) / 1000) : 0;
}

export async function recordAttempt(rule: Rule, key: string): Promise<void> {
    const ref = docRef(rule, key);
    await adminDb.runTransaction(async tx => {
        const data = (await tx.get(ref)).data();
        const now = Date.now();
        const inWindow = data && data.windowStart + rule.windowMs > now;
        const windowStart = inWindow ? data.windowStart : now;
        tx.set(ref, {
            count: inWindow ? data.count + 1 : 1,
            windowStart,
            expiresAt: Timestamp.fromMillis(windowStart + rule.windowMs),
        });
    });
}

export async function clearAttempts(rule: Rule, key: string): Promise<void> {
    await docRef(rule, key).delete();
}

// Vercel sets x-forwarded-for; its first entry is the client address.
export function getClientIp(headers: Headers | Record<string, string | string[] | undefined>): string {
    const get = (name: string) => {
        if (headers instanceof Headers) return headers.get(name) ?? undefined;
        const value = headers[name];
        return Array.isArray(value) ? value[0] : value;
    };
    return get("x-forwarded-for")?.split(",")[0].trim() || get("x-real-ip") || "unknown";
}

export function tooManyRequests(retryAfter: number) {
    const minutes = Math.ceil(retryAfter / 60);
    return Response.json(
        { error: `Terlalu banyak percobaan. Coba lagi dalam ${minutes} menit.` },
        { status: 429, headers: { "Retry-After": String(retryAfter) } },
    );
}
