import { test, before } from "node:test";
import assert from "node:assert/strict";
import { db, call, clearFirestore, register, Timestamp } from "./helpers.mjs";

let owner, member, stranger, code;

before(async () => {
    await clearFirestore();
    owner = await register("owner");
    member = await register("member");
    stranger = await register("stranger");
    await db.collection("householdotp_emails").add({ user_id: owner, email: "home@x.com", password: "x" });
    const later = Timestamp.fromMillis(Date.now() + 3600e3);
    const otp = (category, code, ageMs) => db.collection("netflix_otps").add({
        receiver_email: "home@x.com", category, otp_code: code, is_read: false,
        received_at: Timestamp.fromMillis(Date.now() - ageMs), expiresAt: later,
    });
    await otp("Household", "1111", 10e3);
    await otp("Login", "2222", 20e3);
});

const codes = list => list.map(o => o.otp_code).sort().join();

test("owner creates an invite; someone else's code cannot be revoked", async () => {
    const res = await call("/api/household/invites", { as: owner, method: "POST" });
    assert.equal(res.status, 200);
    code = res.json.code;
    assert.match(code, /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}$/);
    assert.deepEqual((await call("/api/household", { as: owner })).json.invites.map(i => i.code), [code]);
    assert.equal((await call(`/api/household/invites/${code}`, { as: stranger, method: "DELETE" })).status, 404);
});

test("a member joins and sees only the shared categories of the owner's OTPs", async () => {
    assert.equal((await call("/api/household/join", { as: member, method: "POST", body: { code: code.toLowerCase() } })).status, 200);
    const household = (await call("/api/household", { as: member })).json;
    assert.equal(household.role, "member");
    assert.equal(household.ownerUsername, "owner");
    assert.deepEqual(household.categories, ["Household"]);
    assert.equal(codes((await call("/api/otps", { as: member })).json.data), "1111");
    assert.equal((await call("/api/otps", { as: member })).json.data[0].receiver_email, "h***@x.com", "members get a masked address");
    assert.equal((await call("/api/otps", { as: owner })).json.data[0].receiver_email, "home@x.com");
    assert.equal(codes((await call("/api/otps?category=Login", { as: member })).json.data), "");
    const ownerView = (await call("/api/household", { as: owner })).json;
    assert.equal(ownerView.role, "owner");
    assert.deepEqual(ownerView.members.map(m => m.username), ["member"]);
    assert.deepEqual(ownerView.invites, [], "the code was used up");
});

test("invite codes are single-use", async () => {
    const res = await call("/api/household/join", { as: stranger, method: "POST", body: { code } });
    assert.equal(res.status, 400);
    assert.match(res.json.error, /tidak valid/);
});

test("the owner widens the shared categories", async () => {
    assert.equal((await call("/api/household/settings", { as: owner, method: "PUT", body: { memberCategories: [] } })).status, 400);
    assert.equal((await call("/api/household/settings", { as: owner, method: "PUT", body: { memberCategories: ["Household", "Login"] } })).status, 200);
    assert.equal(codes((await call("/api/otps", { as: member })).json.data), "1111,2222");
});

test("members are read-only", async () => {
    assert.equal((await call("/api/emails", { as: member, method: "POST", body: { email: "m@x.com", password: "p" } })).status, 403);
    assert.equal((await call("/api/household/invites", { as: member, method: "POST" })).status, 403);
    assert.equal((await call("/api/household/settings", { as: member, method: "PUT", body: { memberCategories: ["Login"] } })).status, 403);
    const otpId = (await db.collection("netflix_otps").where("otp_code", "==", "1111").get()).docs[0].id;
    assert.equal((await call("/api/otps/read", { as: member, method: "POST", body: { id: otpId } })).status, 404);
    assert.deepEqual((await call("/api/emails", { as: member })).json.data, [], "owner's inboxes are not listed to members");
});

test("only the owner can remove a member, and removal is immediate", async () => {
    assert.equal((await call(`/api/household/members/${member}`, { as: stranger, method: "DELETE" })).status, 404);
    assert.equal((await call(`/api/household/members/${member}`, { as: owner, method: "DELETE" })).status, 200);
    assert.equal((await call("/api/household", { as: member })).json.role, "none");
    assert.deepEqual((await call("/api/otps", { as: member })).json.data, []);
});

test("joining is refused with own inboxes, an expired code, or your own code", async () => {
    const withEmail = await register("hasemail");
    await db.collection("householdotp_emails").add({ user_id: withEmail, email: "own@x.com", password: "x" });
    const fresh = (await call("/api/household/invites", { as: owner, method: "POST" })).json.code;
    const res = await call("/api/household/join", { as: withEmail, method: "POST", body: { code: fresh } });
    assert.equal(res.status, 400);
    assert.match(res.json.error, /Hapus email IMAP/);
    assert.equal((await call("/api/household/join", { as: owner, method: "POST", body: { code: fresh } })).status, 400);

    await db.collection("householdotp_invites").doc("EXPIREDXXX").set({ owner_id: owner, expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    assert.equal((await call("/api/household/join", { as: stranger, method: "POST", body: { code: "EXPIREDXXX" } })).status, 400);
});

test("wrong codes are rate-limited", async () => {
    const guesser = await register("guesser");
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await call("/api/household/join", { as: guesser, method: "POST", body: { code: "WRONG" + i } })).status);
    assert.deepEqual(statuses, [400, 400, 400, 400, 400, 429]);
});

test("a member can leave", async () => {
    const fresh = (await call("/api/household/invites", { as: owner, method: "POST" })).json.code;
    assert.equal((await call("/api/household/join", { as: stranger, method: "POST", body: { code: fresh } })).status, 200);
    assert.equal((await call("/api/household/leave", { as: stranger, method: "POST" })).status, 200);
    assert.equal((await call("/api/household", { as: stranger })).json.role, "none");
});

test("registering with an invite code joins; a wrong code creates no account", async () => {
    const fresh = (await call("/api/household/invites", { as: owner, method: "POST" })).json.code;
    const ok = await call("/api/users/register", { method: "POST", body: { username: "newbie", password: "secret1", inviteCode: fresh } });
    assert.equal(ok.status, 200);
    assert.equal((await call("/api/household", { as: ok.json.userId })).json.role, "member");

    const bad = await call("/api/users/register", { method: "POST", body: { username: "typo", password: "secret1", inviteCode: "NOPE" } });
    assert.equal(bad.status, 400);
    assert.ok((await db.collection("householdotp_users").where("username", "==", "typo").get()).empty);
});

test("manual sync: one request per minute per inbox owner, members request the owner's", async () => {
    const solo = await register("solo");
    const first = await call("/api/emails/sync", { as: solo, method: "POST" });
    assert.equal(first.status, 200);
    assert.equal(first.json.status, "pending");
    const stored = (await db.collection("householdotp_sync_requests").doc(solo).get()).data();
    assert.equal(stored.status, "pending");
    assert.equal(stored.requestedBy, solo);

    const again = await call("/api/emails/sync", { as: solo, method: "POST" });
    assert.equal(again.status, 429);
    assert.ok(Number(again.headers.get("retry-after")) > 50);

    await db.collection("householdotp_sync_requests").doc(solo).update({ status: "done", finishedAt: Timestamp.now() });
    const status = (await call("/api/emails/sync", { as: solo })).json;
    assert.equal(status.status, "done");
    assert.ok(status.finishedAt);

    const fresh = (await call("/api/household/invites", { as: owner, method: "POST" })).json.code;
    const kid = await register("kid");
    await call("/api/household/join", { as: kid, method: "POST", body: { code: fresh } });
    assert.equal((await call("/api/emails/sync", { as: kid, method: "POST" })).status, 200);
    assert.equal((await db.collection("householdotp_sync_requests").doc(owner).get()).data().requestedBy, kid, "member's request is for the owner's inboxes");
    assert.equal((await call("/api/emails/sync", { as: owner, method: "POST" })).status, 429, "shared cooldown with the owner");
});

test("audit log: allowed accesses are recorded and only the owner can read them", async () => {
    const boss = await register("boss");
    const kid2 = await register("kid2");
    const outsider = await register("outsider");
    await db.collection("householdotp_emails").add({ user_id: boss, email: "boss@x.com", password: "x" });
    const later = Timestamp.fromMillis(Date.now() + 3600e3);
    const household = await db.collection("netflix_otps").add({ receiver_email: "boss@x.com", category: "Household", otp_code: "7777", is_read: false, received_at: Timestamp.now(), expiresAt: later });
    const login = await db.collection("netflix_otps").add({ receiver_email: "boss@x.com", category: "Login", otp_code: "8888", is_read: false, received_at: Timestamp.now(), expiresAt: later });
    const code = (await call("/api/household/invites", { as: boss, method: "POST" })).json.code;
    await call("/api/household/join", { as: kid2, method: "POST", body: { code } });

    assert.equal((await call("/api/otps/access", { as: kid2, method: "POST", body: { id: household.id, action: "copy" } })).status, 200);
    assert.equal((await call("/api/otps/access", { as: kid2, method: "POST", body: { id: login.id, action: "copy" } })).status, 404, "category not shared with members");
    assert.equal((await call("/api/otps/access", { as: outsider, method: "POST", body: { id: household.id, action: "copy" } })).status, 404);
    assert.equal((await call("/api/otps/access", { as: kid2, method: "POST", body: { id: household.id, action: "delete" } })).status, 400);
    assert.equal((await call("/api/otps/access", { as: boss, method: "POST", body: { id: login.id, action: "open_link" } })).status, 200);

    const audit = (await call("/api/household/audit", { as: boss })).json.data;
    assert.deepEqual(audit.map(e => [e.username, e.isOwner, e.action, e.category]), [
        ["boss", true, "open_link", "Login"],
        ["kid2", false, "copy", "Household"],
    ]);
    assert.equal((await call("/api/household/audit", { as: kid2 })).status, 403);
    assert.deepEqual((await call("/api/household/audit", { as: outsider })).json.data, [], "others see only their own inboxes");
    const stored = (await db.collection("householdotp_audit").where("inbox_owner_id", "==", boss).get()).docs[0].data();
    assert.ok(stored.expiresAt.toMillis() > Date.now() + 89 * 86400e3, "kept 90 days");
});
