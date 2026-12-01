const { test } = require("node:test");
const assert = require("node:assert/strict");
const netflix = require("../../parsers/netflix");
const { findParser } = require("../../parsers");

const parse = (subject, body) => netflix.parse({ subject, body });

test("recognises Netflix senders by address or name", () => {
    assert.ok(netflix.matches({ fromAddress: "info@account.netflix.com" }));
    assert.ok(netflix.matches({ fromAddress: "no-reply@mailer.example", fromName: "Netflix" }));
    assert.ok(!netflix.matches({ fromAddress: "friend@example.com", fromName: "Friend" }));
    assert.equal(findParser({ fromAddress: "INFO@NETFLIX.COM" }), netflix);
    assert.equal(findParser({ fromAddress: "friend@example.com" }), undefined);
});

test("categorises Indonesian subjects", () => {
    assert.equal(parse("Kode akses sementaramu", "Kode: 1234").category, "Household");
    assert.equal(parse("Kode masukmu", "Kode: 1234").category, "Login");
    assert.equal(parse("Kode verifikasi Netflix", "Kode: 1234").category, "Verifikasi");
    assert.equal(parse("Permintaan ubah email", "Kode: 1234").category, "Ubah Email");
    assert.equal(parse("Atur ulang sandi Netflix", "Kode: 1234").category, "Reset Password");
});

test("categorises English subjects", () => {
    assert.equal(parse("Your temporary access code", "1234").category, "Household");
    assert.equal(parse("Netflix Household update", "1234").category, "Household");
    assert.equal(parse("Your sign-in code", "1234").category, "Login");
    assert.equal(parse("Your verification code", "1234").category, "Verifikasi");
    assert.equal(parse("Confirm change email request", "1234").category, "Ubah Email");
    assert.equal(parse("Forgot password?", "1234").category, "Reset Password");
});

test("extracts 4 to 6 digit codes and ignores longer numbers", () => {
    assert.deepEqual(parse("Your sign-in code", "Enter 4821 to sign in"), { category: "Login", code: "4821" });
    assert.equal(parse("Your sign-in code", "Code 123456").code, "123456");
    assert.equal(parse("Your sign-in code", "Ref 1234567 then code 9876").code, "9876");
});

test("falls back to the first link when there is no code", () => {
    const body = "Tap to confirm: https://www.netflix.com/account/travel/verify?nftoken=abc123 (valid 15 minutes)";
    assert.deepEqual(parse("Kode akses sementara", body), {
        category: "Household",
        code: "https://www.netflix.com/account/travel/verify?nftoken=abc123",
    });
});

test("a verify link in an uncategorised email counts as Verifikasi", () => {
    assert.equal(parse("Action needed", "https://netflix.com/verify/phonenumber?x=1").category, "Verifikasi");
    assert.equal(parse("Action needed", "https://netflix.com/browse").category, "Lainnya");
});

test("returns null when there is neither a code nor a link", () => {
    assert.equal(parse("Your sign-in code", "No code here"), null);
});
