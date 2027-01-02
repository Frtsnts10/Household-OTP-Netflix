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
// Failed requests a test triggers on purpose (URL substrings).
const expectedFailures = ["/api/auth/callback/credentials"];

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
    // A second inbox whose login keeps failing; 127.0.0.1:1 refuses connections at once.
    await db.collection("householdotp_emails").add({
        user_id: userId, email: "broken@x.com", password: "x", imap_host: "127.0.0.1", imap_port: 1,
        lastSyncStatus: "auth_error", lastSyncAt: Timestamp.fromMillis(now - 60e3), consecutiveFailures: 5, lastErrorMessage: "Invalid credentials",
    });

    browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined });
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.on("pageerror", e => pageErrors.push(e.message));
    // Chrome logs failed responses as console errors without their URL, so they are
    // recorded from the network instead. The credentials callback answers 401 by design
    // when a code is needed (2FA_REQUIRED), which the login page handles.
    page.on("console", m => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) pageErrors.push(m.text()); });
    page.on("response", r => {
        if (r.status() >= 400 && !expectedFailures.some(p => r.url().includes(p))) pageErrors.push(`${r.status()} ${r.url()}`);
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

test("copying a code is recorded in the access history", async () => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    // 1234 is the newest code, so it is the one in the main card.
    await page.getByRole("button", { name: "Salin Kode", exact: true }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), "1234");
    let entries = [];
    for (let i = 0; i < 20 && entries.length === 0; i++) {
        entries = (await db.collection("householdotp_audit").where("user_id", "==", userId).get()).docs.map(d => d.data());
        if (entries.length === 0) await new Promise(r => setTimeout(r, 250));
    }
    assert.equal(entries.length, 1);
    assert.equal(entries[0].action, "copy");
    assert.equal(entries[0].category, "Household");
});

test("Cek Sekarang requests a check and shows OTPs it finds", async () => {
    await page.getByRole("button", { name: "Cek Sekarang" }).click();
    // Stand in for the syncNow Cloud Function: wait for the request, add an OTP, finish.
    const request = db.collection("householdotp_sync_requests").doc(userId);
    for (let i = 0; i < 40 && !(await request.get()).exists; i++) await new Promise(r => setTimeout(r, 250));
    await db.collection("netflix_otps").add({
        receiver_email: "home@x.com", category: "Household", otp_code: "4242", is_read: false,
        received_at: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() + 3600e3),
    });
    await request.update({ status: "done", finishedAt: Timestamp.now() });
    await page.waitForSelector("text=4242");
    await page.getByText("Inbox sudah dicek.").waitFor();
    await page.getByRole("button", { name: /Cek lagi dalam \d+ dtk/ }).waitFor();
});

test("polling fetches only newer OTPs and pauses while the tab is hidden", async () => {
    const urls = [];
    const record = r => { if (r.url().includes("/api/otps")) urls.push(r.url()); };
    page.on("request", record);
    await db.collection("netflix_otps").add({
        receiver_email: "home@x.com", category: "Household", otp_code: "6363", is_read: false,
        received_at: Timestamp.now(), expiresAt: Timestamp.fromMillis(Date.now() + 3600e3),
    });
    await page.waitForSelector("text=6363", { timeout: 15000 });
    assert.ok(urls.some(u => u.includes("since=")), "incremental request used");
    assert.ok(await page.isVisible("text=1234"), "earlier OTPs kept after merging");

    await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    const before = urls.length;
    await page.waitForTimeout(11000);
    assert.equal(urls.length, before, "no polling while hidden");
    await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForTimeout(500);
    assert.ok(urls.length > before, "fetched again once visible");
    page.off("request", record);
});

test("dashboard warns about an inbox whose login fails", async () => {
    const alert = page.getByRole("alert").filter({ hasText: "email bermasalah" });
    await alert.waitFor();
    const text = await alert.textContent();
    assert.match(text, /broken@x\.com/);
    assert.match(text, /perbarui App Password/);
    assert.doesNotMatch(text, /home@x\.com/);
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

test("splash while the session is checked, skeletons while settings load", async () => {
    const context = await browser.newContext({ storageState: await page.context().storageState() });
    const tab = await context.newPage();
    // Holds matching requests until the returned function is called.
    const hold = async glob => {
        let release;
        const released = new Promise(r => { release = r; });
        await tab.route(glob, async route => { await released; await route.continue(); });
        return release;
    };
    const skeletons = tab.getByTestId("card-skeleton");
    const releaseSession = await hold("**/api/auth/session");
    const releaseHousehold = await hold("**/api/household");
    await tab.route("**/api/users/telegram", route => route.fulfill({ status: 500, body: "{}" }));
    await tab.goto(BASE + "/profile");
    await tab.getByText("Household OTP", { exact: true }).waitFor();
    assert.equal(await tab.getByText("Pengaturan").count(), 0);
    releaseSession();
    await tab.getByRole("heading", { name: "Pengaturan" }).waitFor();
    await skeletons.first().waitFor();
    releaseHousehold();
    await tab.getByText("Riwayat Akses OTP").waitFor();
    // A card whose request fails disappears instead of loading forever.
    await tab.waitForFunction(() => !document.querySelector('[data-testid="card-skeleton"]'));
    assert.equal(await tab.getByText("Notifikasi Telegram").count(), 0);
    await context.close();
});

test("profile: owner sees the access history", async () => {
    await page.waitForSelector("text=Riwayat Akses OTP");
    await page.getByText("menyalin kode").first().waitFor();
});

test("profile: shows sync status and offers to update a failing app password", async () => {
    await page.waitForSelector("text=Dijeda: login gagal berulang kali");
    await page.getByRole("button", { name: "Perbarui App Password" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByLabel("Sandi aplikasi baru").fill("new-app-password");
    expectedFailures.push("/api/emails/");
    await dialog.getByRole("button", { name: "Simpan" }).click();
    await dialog.getByText("Gagal login ke server email").waitFor();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await dialog.waitFor({ state: "detached" });
    expectedFailures.pop();
});

test("profile: unticking a category and saving stores the preference", async () => {
    page.once("dialog", d => d.accept());
    await page.getByRole("group", { name: "Kategori di dashboard" }).getByRole("checkbox", { name: "Verifikasi" }).click({ force: true });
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
    // The bound-email row (the access history lists the address too).
    const homeRow = page.locator("li", { hasText: "home@x.com", has: page.getByRole("button", { name: "Hapus email" }) });
    await homeRow.getByRole("button", { name: "Hapus email" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    await dialog.getByRole("button", { name: "Batal" }).click();
    await dialog.waitFor({ state: "detached" });
    assert.ok(await homeRow.isVisible(), "cancel keeps the email");
    await homeRow.getByRole("button", { name: "Hapus email" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Ya, Hapus" }).click();
    await homeRow.waitFor({ state: "detached" });
    const left = (await db.collection("householdotp_emails").where("user_id", "==", userId).get()).docs.map(d => d.data().email);
    assert.deepEqual(left, ["broken@x.com"]);
});

test("2FA: enable through the modal, then log in with a code", async () => {
    await page.getByRole("button", { name: "Aktifkan 2FA" }).click();
    // By name: the previous test's dialog may still be fading out.
    const dialog = page.getByRole("dialog", { name: "Konfigurasi 2FA" });
    await dialog.waitFor();
    const secret = (await db.collection("householdotp_users").doc(userId).get()).data().two_factor_secret;
    page.once("dialog", d => d.accept());
    await dialog.getByRole("textbox").fill(speakeasy.totp({ secret, encoding: "base32" }));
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
