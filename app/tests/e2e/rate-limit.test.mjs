import { test, before } from "node:test";
import assert from "node:assert/strict";
import { db, call, clearFirestore, register, login } from "./helpers.mjs";

before(clearFirestore);

test("register: 3 per hour per IP, then 429 with Retry-After", async () => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await call("/api/users/register", { method: "POST", body: { username: "r" + i, password: "secret1" }, ip: "10.200.0.1" })).status);
    assert.deepEqual(statuses, [200, 200, 200, 429]);
    const blocked = await call("/api/users/register", { method: "POST", body: { username: "rx", password: "secret1" }, ip: "10.200.0.1" });
    assert.equal(blocked.headers.get("retry-after"), "3600");
    assert.equal((await call("/api/users/register", { method: "POST", body: { username: "r9", password: "secret1" }, ip: "10.200.0.2" })).status, 200);
});

test("login: 5 failures per IP + username block even the right password", async () => {
    await register("victim");
    await register("bystander");
    for (let i = 0; i < 5; i++) assert.equal((await login("victim", "wrong", "10.201.0.1")).result, "Username atau password salah");
    assert.match((await login("victim", "secret1", "10.201.0.1")).result, /^TOO_MANY_ATTEMPTS:\d+$/);
    assert.equal((await login("victim", "secret1", "10.201.0.2")).result, "OK", "other IP unaffected");
    assert.equal((await login("bystander", "secret1", "10.201.0.1")).result, "OK", "other user unaffected");
});

test("login: success resets the counter", async () => {
    await register("forgetful");
    for (let i = 0; i < 4; i++) await login("forgetful", "wrong", "10.202.0.1");
    assert.equal((await login("forgetful", "secret1", "10.202.0.1")).result, "OK");
    for (let i = 0; i < 4; i++) assert.equal((await login("forgetful", "wrong", "10.202.0.1")).result, "Username atau password salah");
});

test("2FA verify: 5 failures per user, then 429", async () => {
    const id = await register("twofa");
    await call("/api/users/2fa/generate", { as: id, method: "POST" });
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await call("/api/users/2fa/verify", { as: id, method: "POST", body: { token: "000000" } })).status);
    assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
});

test("counters expire and do not store raw IPs or usernames", async () => {
    const docs = (await db.collection("auth_rate_limits").get()).docs;
    assert.ok(docs.length > 0);
    for (const doc of docs) {
        assert.ok(doc.data().expiresAt);
        assert.doesNotMatch(doc.id, /10\.|victim|forgetful/);
    }
});
