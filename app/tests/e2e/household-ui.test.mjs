// Browser test of household sharing: the owner creates an invite on the profile page,
// a new user registers through the invite link and sees the owner's shared OTPs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { db, clearFirestore, register, BASE, Timestamp } from "./helpers.mjs";

let browser;
const pageErrors = [];
const watch = page => {
    page.on("pageerror", e => pageErrors.push(e.message));
    page.on("response", r => { if (r.status() >= 400) pageErrors.push(`${r.status()} ${r.url()}`); });
};
async function login(page, username) {
    await page.goto(BASE + "/login");
    await page.fill('input[type="text"]', username);
    await page.fill('input[type="password"]', "secret1");
    await page.keyboard.press("Enter");
    await page.waitForURL(BASE + "/");
}

before(async () => {
    await clearFirestore();
    const owner = await register("pemilik");
    await db.collection("householdotp_emails").add({ user_id: owner, email: "netflix@rumah.com", password: "x", lastSyncStatus: "ok", lastSyncAt: Timestamp.now(), consecutiveFailures: 0 });
    const later = Timestamp.fromMillis(Date.now() + 3600e3);
    await db.collection("netflix_otps").add({ receiver_email: "netflix@rumah.com", category: "Household", otp_code: "5151", is_read: false, received_at: Timestamp.now(), expiresAt: later });
    await db.collection("netflix_otps").add({ receiver_email: "netflix@rumah.com", category: "Login", otp_code: "7373", is_read: false, received_at: Timestamp.now(), expiresAt: later });
    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
});

after(async () => { await browser?.close(); });

test("owner invites, a new user registers with the link and sees the shared OTPs", async () => {
    const ownerContext = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
    const ownerPage = await ownerContext.newPage();
    watch(ownerPage);
    await login(ownerPage, "pemilik");
    await ownerPage.goto(BASE + "/profile");
    await ownerPage.getByRole("button", { name: "Buat kode" }).click();
    await ownerPage.getByRole("button", { name: "Salin link undangan" }).click();
    const link = await ownerPage.evaluate(() => navigator.clipboard.readText());
    assert.match(link, /\/register\?invite=[A-Z0-9]{10}$/);

    const memberPage = await (await browser.newContext()).newPage();
    watch(memberPage);
    await memberPage.goto(link);
    const code = new URL(link).searchParams.get("invite");
    assert.equal(await memberPage.getByLabel("Kode Undangan Rumah Tangga (opsional)").inputValue(), code, "code pre-filled from the link");
    await memberPage.getByLabel("Nama Lengkap").fill("Adik");
    await memberPage.getByLabel("Email").fill("adik@x.com");
    await memberPage.getByLabel("Username Baru").fill("adik");
    await memberPage.getByLabel("Password Baru").fill("secret1");
    await memberPage.getByLabel("Konfirmasi Password").fill("secret1");
    await memberPage.getByRole("button", { name: "Daftar Akun" }).click();
    await memberPage.waitForURL(/\/login\?registered=true$/);

    await login(memberPage, "adik");
    await memberPage.waitForSelector("text=5151");
    const text = await memberPage.textContent("body");
    assert.match(text, /OTP rumah tangga milik\s*pemilik/);
    assert.ok(!text.includes("7373"), "Login OTP is not shared by default");
    assert.equal(await memberPage.getByRole("button", { name: "Login", exact: true }).count(), 0, "no tab for an unshared category");

    await memberPage.goto(BASE + "/profile");
    await memberPage.waitForSelector("text=Keluar dari rumah tangga");
    assert.ok(await memberPage.isVisible("text=Anda tidak perlu menambah email sendiri"), "members get no IMAP form");

    await ownerPage.reload();
    await ownerPage.waitForSelector("text=@adik");
    await ownerPage.getByRole("button", { name: "Keluarkan adik" }).click();
    await ownerPage.waitForSelector("text=Belum ada anggota.");
    await memberPage.goto(BASE + "/");
    await memberPage.waitForTimeout(1500);
    assert.ok(!(await memberPage.textContent("body")).includes("5151"), "a removed member sees nothing at once");
});

test("no page errors", () => {
    assert.deepEqual(pageErrors, []);
});
