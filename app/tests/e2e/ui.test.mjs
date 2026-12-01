// Browser test: logs in through the UI and checks the dashboard and profile pages.
// Uses PLAYWRIGHT_CHROMIUM_EXECUTABLE if set, else Playwright's own Chromium.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import { db, clearFirestore, register, BASE, Timestamp } from "./helpers.mjs";

const speakeasy = createRequire(import.meta.url)("speakeasy");
let browser, page, userId;
const pageErrors = [];

before(async () => {
    await clearFirestore();
    userId = await register("uiuser");
    await db.collection("householdotp_emails").add({ user_id: userId, email: "home@x.com", password: "x", imap_host: "imap.x.com", imap_port: 993 });
    const now = Date.now();
    const otp = (category, code, ageMs) => db.collection("netflix_otps").add({
        receiver_email: "home@x.com", category, otp_code: code, is_read: false,
        received_at: Timestamp.fromMillis(now - ageMs), expiresAt: Timestamp.fromMillis(now + 3600e3),
    });
    await otp("Household", "1234", 60e3);
    await otp("Login", "9876", 120e3);

    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("pageerror", e => pageErrors.push(e.message));
    // Chrome logs failed responses as console errors without their URL, so they are
    // recorded from the network instead. The credentials callback answers 401 by design
    // when a code is needed (2FA_REQUIRED), which the login page handles.
    page.on("console", m => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) pageErrors.push(m.text()); });
    page.on("response", r => {
        if (r.status() >= 400 && !r.url().includes("/api/auth/callback/credentials")) pageErrors.push(`${r.status()} ${r.url()}`);
    });
});

after(async () => { await browser?.close(); });

const bodyText = () => page.textContent("body");

test("login through the form lands on the dashboard with OTPs", async () => {
    await page.goto(BASE + "/login");
    await page.fill('input[type="text"]', "uiuser");
    await page.fill('input[type="password"]', "secret1");
    await page.keyboard.press("Enter");
    await page.waitForURL(BASE + "/");
    await page.waitForSelector("text=1234");
    const text = await bodyText();
    assert.ok(text.includes("1234") && text.includes("9876"));
});

test("a category tab shows only its OTPs", async () => {
    await page.getByRole("button", { name: "Login", exact: true }).click();
    await page.waitForFunction(() => document.body.innerText.includes("9876") && !document.body.innerText.includes("1234"));
});

test("profile shows the username and bound email", async () => {
    await page.goto(BASE + "/profile");
    await page.waitForSelector("text=home@x.com");
    assert.equal(await page.inputValue('input[value="uiuser"]'), "uiuser");
});

test("profile: unticking a category and saving stores the preference", async () => {
    page.once("dialog", d => d.accept());
    await page.getByRole("checkbox", { name: "Verifikasi" }).click({ force: true });
    await page.getByRole("button", { name: "Simpan Preferensi" }).click();
    let stored;
    for (let i = 0; i < 20; i++) {
        stored = (await db.collection("householdotp_users").doc(userId).get()).data().preferences;
        if (!stored.includes("Verifikasi")) break;
        await new Promise(r => setTimeout(r, 250));
    }
    assert.ok(!JSON.parse(stored).includes("Verifikasi"), stored);
});

test("profile: deleting an email asks for confirmation", async () => {
    await page.getByRole("button", { name: "Hapus email" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.ok(await page.isVisible("text=home@x.com"), "cancel keeps the email");
    await page.getByRole("button", { name: "Hapus email" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Ya, Hapus" }).click();
    await page.waitForSelector("text=home@x.com", { state: "detached" });
    assert.equal((await db.collection("householdotp_emails").where("user_id", "==", userId).get()).size, 0);
});

test("2FA: enable through the modal, then log in with a code", async () => {
    await page.getByRole("button", { name: "Aktifkan 2FA" }).click();
    await page.getByRole("dialog").waitFor();
    const secret = (await db.collection("householdotp_users").doc(userId).get()).data().two_factor_secret;
    page.once("dialog", d => d.accept());
    await page.getByRole("dialog").getByRole("textbox").fill(speakeasy.totp({ secret, encoding: "base32" }));
    await page.waitForSelector("text=2FA Aktif");
    assert.equal((await db.collection("householdotp_users").doc(userId).get()).data().two_factor_enabled, true);

    await page.context().clearCookies();
    await page.goto(BASE + "/login");
    await page.fill('input[type="text"]', "uiuser");
    await page.fill('input[type="password"]', "secret1");
    await page.keyboard.press("Enter");
    await page.waitForSelector("text=Kode 2FA");
    // The form submits by itself once six digits are typed.
    await page.getByRole("textbox").fill(speakeasy.totp({ secret, encoding: "base32" }));
    await page.waitForURL(BASE + "/");
});

test("no page or console errors", () => {
    assert.deepEqual(pageErrors.filter(e => !/favicon/.test(e)), []);
});
