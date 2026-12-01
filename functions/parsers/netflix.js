// Netflix emails: the category comes from the subject (Indonesian or English),
// the code is the first 4-6 digit number in the body, or else the first link.
const CATEGORY_BY_SUBJECT = [
    ["Household", ["kode akses sementara", "temporary access", "household"]],
    ["Login", ["kode masukmu", "sign-in code", "sign in"]],
    ["Verifikasi", ["kode verifikasi", "verification code", "verify"]],
    ["Ubah Email", ["ubah email", "update email", "change email"]],
    ["Reset Password", ["reset password", "lupa sandi", "forgot password", "atur ulang sandi", "reset sandi"]],
];

module.exports = {
    service: "netflix",

    matches({ fromAddress = "", fromName = "" }) {
        return fromAddress.toLowerCase().includes("netflix") || fromName.toLowerCase().includes("netflix");
    },

    // Returns { category, code } or null when the message has neither a code nor a link.
    parse({ subject = "", body = "" }) {
        const lowerSubject = subject.toLowerCase();
        const match = CATEGORY_BY_SUBJECT.find(([, phrases]) => phrases.some(p => lowerSubject.includes(p)));
        let category = match ? match[0] : "Lainnya";

        const codeMatch = body.match(/\b\d{4,6}\b/);
        if (codeMatch) return { category, code: codeMatch[0] };

        const linkMatch = body.match(/https?:\/\/[^\s\])"'>]+/);
        if (!linkMatch) return null;
        const link = linkMatch[0];
        if (category === "Lainnya" && (link.includes("phonenumber") || link.includes("verify"))) {
            category = "Verifikasi";
        }
        return { category, code: link };
    },
};
