import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createRequire } from "node:module";
import { db, call, clearFirestore, register, Timestamp } from "./helpers.mjs";

// Fake Telegram API on the port tests/e2e/run.mjs passes as TELEGRAM_API_BASE.
const sent = [];
const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", c => { body += c; });
    req.on("end", () => {
        const message = JSON.parse(body || "{}");
        sent.push({ path: req.url, ...message });
        res.setHeader("content-type", "application/json");
        if (message.chat_id === "bad") {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, description: "Bad Request: chat not found" }));
        } else {
            res.end(JSON.stringify({ ok: true, result: {} }));
        }
    });
});
const functionsCrypto = createRequire(import.meta.url)("../../../functions/imapCrypto.js");
let owner, member;

before(async () => {
    await new Promise(r => server.listen(3199, "127.0.0.1", r));
    await clearFirestore();
    owner = await register("tgowner");
    member = await register("tgmember");
    const code = (await call("/api/household/invites", { as: owner, method: "POST" })).json.code;
    await call("/api/household/join", { as: member, method: "POST", body: { code } });
});
after(() => server.close());

test("saving sends a test message and stores the token encrypted", async () => {
    assert.equal((await call("/api/users/telegram", { as: owner })).json.configured, false);
    assert.equal((await call("/api/users/telegram", { as: owner, method: "PUT", body: { chatId: "42", categories: ["Household"] } })).status, 400, "token required the first time");
    const res = await call("/api/users/telegram", { as: owner, method: "PUT", body: { botToken: "111:SECRET", chatId: "42", categories: ["Household", "Login"] } });
    assert.equal(res.status, 200);
    assert.equal(sent.at(-1).path, "/bot111:SECRET/sendMessage");
    assert.equal(sent.at(-1).chat_id, "42");
    const stored = (await db.collection("householdotp_users").doc(owner).get()).data().telegram;
    assert.ok(functionsCrypto.isEncrypted(stored.botToken), "token encrypted at rest");
    assert.equal(stored.chatId, "42");
    const view = (await call("/api/users/telegram", { as: owner })).json;
    assert.deepEqual(view, { configured: true, chatId: "42", categories: ["Household", "Login"] });
});

test("a rejected test message saves nothing; an empty token keeps the stored one", async () => {
    const bad = await call("/api/users/telegram", { as: owner, method: "PUT", body: { chatId: "bad", categories: ["Household"] } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /chat not found/);
    assert.equal((await db.collection("householdotp_users").doc(owner).get()).data().telegram.chatId, "42");

    assert.equal((await call("/api/users/telegram", { as: owner, method: "PUT", body: { chatId: "43", categories: ["Login"] } })).status, 200);
    assert.equal(sent.at(-1).path, "/bot111:SECRET/sendMessage", "stored token reused");
    assert.equal((await db.collection("householdotp_users").doc(owner).get()).data().telegram.chatId, "43");
});

test("validation, members, and turning it off", async () => {
    assert.equal((await call("/api/users/telegram", { as: owner, method: "PUT", body: { chatId: "42", categories: [] } })).status, 400);
    assert.equal((await call("/api/users/telegram", { as: owner, method: "PUT", body: { chatId: "42", categories: ["Nope"] } })).status, 400);
    assert.equal((await call("/api/users/telegram", { as: member })).status, 403);
    assert.equal((await call("/api/users/telegram", { as: owner, method: "DELETE" })).status, 200);
    assert.equal((await call("/api/users/telegram", { as: owner })).json.configured, false);
});

test("otps ?since= returns only newer OTPs", async () => {
    await db.collection("householdotp_emails").add({ user_id: owner, email: "since@x.com", password: "x" });
    const base = { receiver_email: "since@x.com", category: "Household", is_read: false, expiresAt: Timestamp.fromMillis(Date.now() + 3600e3) };
    const t0 = Date.now();
    await db.collection("netflix_otps").add({ ...base, otp_code: "OLD", received_at: Timestamp.fromMillis(t0 - 60e3) });
    await db.collection("netflix_otps").add({ ...base, otp_code: "NEW", received_at: Timestamp.fromMillis(t0 - 1e3) });
    const since = new Date(t0 - 30e3).toISOString();
    assert.deepEqual((await call(`/api/otps?since=${since}`, { as: owner })).json.data.map(o => o.otp_code), ["NEW"]);
    assert.deepEqual((await call(`/api/otps?since=${encodeURIComponent(new Date(t0).toISOString())}`, { as: owner })).json.data, []);
    assert.equal((await call("/api/otps?since=garbage", { as: owner })).json.data.length, 2, "an invalid since is ignored");
});
