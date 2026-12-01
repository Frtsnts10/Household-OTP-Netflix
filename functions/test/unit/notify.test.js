const { test } = require("node:test");
const assert = require("node:assert/strict");
const { formatMessage } = require("../../notify");

test("formats codes and links", () => {
    assert.equal(formatMessage({ category: "Household", code: "4821", receiverEmail: "a@x.com" }), "Netflix Household\nKode: 4821\nEmail: a@x.com");
    assert.match(formatMessage({ category: "Verifikasi", code: "https://netflix.com/v?x=1", receiverEmail: "a@x.com" }), /^Netflix Verifikasi\nLink: https:\/\/netflix\.com\/v\?x=1\n/);
});
