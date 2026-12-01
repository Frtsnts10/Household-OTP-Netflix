// Browser test: logs in through the UI and checks the dashboard and profile pages.
// Uses PLAYWRIGHT_CHROMIUM_EXECUTABLE if set, else Playwright's own Chromium.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { db, clearFirestore, register, BASE, Timestamp } from "./helpers.mjs";

let browser, page;
const pageErrors = [];

before(async () => {
    await clearFirestore();
    const userId = await register("uiuser");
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
    page.on("console", m => { if (m.type() === "error") pageErrors.push(m.text()); });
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

test("no page or console errors", () => {
    assert.deepEqual(pageErrors.filter(e => !/favicon/.test(e)), []);
});
