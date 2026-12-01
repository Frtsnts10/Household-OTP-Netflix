// Shared helpers for end-to-end tests. They expect the app on E2E_BASE_URL and the
// Firestore emulator on FIRESTORE_EMULATOR_HOST; tests/e2e/run.mjs sets both up.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { initializeApp, getApps } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { encode } = require("next-auth/jwt");

export const BASE = process.env.E2E_BASE_URL || "http://localhost:3105";
export const PROJECT = process.env.GCLOUD_PROJECT || "demo-test";
export const SECRET = process.env.NEXTAUTH_SECRET || "e2e-secret";
export { Timestamp };

if (!getApps().length) initializeApp({ projectId: PROJECT });
export const db = getFirestore();

export async function clearFirestore() {
    await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
}

// Each call gets its own client address, so per-IP rate limits never interfere.
let ipCounter = 0;
export const nextIp = () => `10.${(++ipCounter >> 8) & 255}.${ipCounter & 255}.${Math.floor(Math.random() * 250) + 1}`;

export async function sessionCookie(userId) {
    return "next-auth.session-token=" + await encode({ token: { id: userId, name: userId }, secret: SECRET });
}

// fetch against the app, optionally signed in as `as` (a user id).
export async function call(path, { as, method = "GET", body, ip = nextIp() } = {}) {
    const headers = { "x-forwarded-for": ip };
    if (as) headers.cookie = await sessionCookie(as);
    if (body) headers["content-type"] = "application/json";
    const res = await fetch(BASE + path, { method, headers, redirect: "manual", body: body ? JSON.stringify(body) : undefined });
    let json = null;
    try { json = await res.json(); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, json };
}

export async function register(username, password = "secret1", ip = nextIp()) {
    const res = await call("/api/users/register", { method: "POST", body: { username, password }, ip });
    return res.json?.userId;
}

// Logs in through next-auth's credentials flow. Returns "OK" or next-auth's error code,
// plus the cookie header of the resulting session.
export async function login(username, password, ip = nextIp(), extra = {}) {
    const jar = {};
    const keep = res => (res.headers.getSetCookie?.() || []).forEach(c => {
        const [pair] = c.split(";");
        const i = pair.indexOf("=");
        jar[pair.slice(0, i)] = pair.slice(i + 1);
    });
    const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
    let res = await fetch(BASE + "/api/auth/csrf");
    keep(res);
    const { csrfToken } = await res.json();
    res = await fetch(BASE + "/api/auth/callback/credentials", {
        method: "POST", redirect: "manual",
        headers: { "content-type": "application/x-www-form-urlencoded", cookie: cookie(), "x-forwarded-for": ip },
        body: new URLSearchParams({ csrfToken, username, password, json: "true", ...extra }),
    });
    keep(res);
    let location = res.headers.get("location") || "";
    try { location = (await res.json()).url || location; } catch { /* redirect without body */ }
    const error = new URL(location, BASE).searchParams.get("error");
    return { result: error || (jar["next-auth.session-token"] ? "OK" : "NO_SESSION"), cookie: cookie() };
}
