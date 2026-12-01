// Starts the built app (`next build` first) against the Firestore emulator and runs
// the end-to-end tests. Use through `npm run test:e2e`, which starts the emulator.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";

if (!process.env.FIRESTORE_EMULATOR_HOST) {
    console.error("FIRESTORE_EMULATOR_HOST is not set; run through `npm run test:e2e`.");
    process.exit(1);
}

const port = 3105;
const env = {
    ...process.env,
    GCLOUD_PROJECT: process.env.GCLOUD_PROJECT || "demo-test",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.GCLOUD_PROJECT || "demo-test",
    NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET || "e2e-secret",
    NEXTAUTH_URL: `http://localhost:${port}`,
    IMAP_ENCRYPTION_KEY: process.env.IMAP_ENCRYPTION_KEY || randomBytes(32).toString("base64"),
    E2E_BASE_URL: `http://localhost:${port}`,
    // tests/e2e/telegram.test.mjs runs a fake Telegram API here.
    TELEGRAM_API_BASE: "http://127.0.0.1:3199",
};

// Own process group, so stopping it also stops next-server; a leftover server would
// keep `firebase emulators:exec` waiting forever.
const server = spawn("node_modules/.bin/next", ["start", "-p", String(port)], { env, stdio: ["ignore", "inherit", "inherit"], detached: true });
const stop = () => { try { process.kill(-server.pid, "SIGTERM"); } catch { /* already gone */ } };

let up = false;
for (let i = 0; i < 60 && !up; i++) {
    try { up = (await fetch(`${env.E2E_BASE_URL}/login`)).ok; } catch { /* not yet */ }
    if (!up) await new Promise(r => setTimeout(r, 1000));
}
if (!up) { stop(); console.error("App did not start"); process.exit(1); }

const files = readdirSync("tests/e2e").filter(f => f.endsWith(".test.mjs")).map(f => `tests/e2e/${f}`);
// Files share the emulator, so they run one at a time.
const tests = spawn("node", ["--test", "--test-concurrency=1", ...files], { env, stdio: "inherit" });
tests.on("exit", code => { stop(); process.exit(code ?? 1); });
