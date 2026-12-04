#!/usr/bin/env node
// One-off cleanup of data written before the current schema. Safe to run more than once.
//
//   cd functions
//   GOOGLE_APPLICATION_CREDENTIALS=../app/serviceAccountKey.json \
//   IMAP_ENCRYPTION_KEY=<same key as the app> \
//   node scripts/migrate-legacy-data.js            # report only, changes nothing
//   node scripts/migrate-legacy-data.js --apply    # make the changes
//   node scripts/migrate-legacy-data.js --apply --delete-legacy   # also delete email_accounts
//
// It does three things:
// 1. Gives every netflix_otps document without `expiresAt` one (received_at + 24h),
//    so the TTL policy removes old OTPs too.
// 2. Copies each email_accounts document that has a user_id into householdotp_emails
//    (password encrypted), unless that user already has that email bound.
//    Documents without user_id belong to no user: nobody can see their OTPs, so they
//    are reported and not copied.
// 3. With --delete-legacy, deletes every email_accounts document afterwards.
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const imapCrypto = require("../imapCrypto");

const OTP_TTL_MS = 24 * 60 * 60 * 1000;
const apply = process.argv.includes("--apply");
const deleteLegacy = process.argv.includes("--delete-legacy");

initializeApp();
const db = getFirestore();

async function backfillOtpExpiry() {
    const snap = await db.collection("netflix_otps").get();
    const missing = snap.docs.filter(doc => !doc.data().expiresAt);
    console.log(`netflix_otps: ${snap.size} total, ${missing.length} without expiresAt`);
    if (!apply) return;
    for (const doc of missing) {
        const receivedAt = doc.data().received_at;
        const base = receivedAt ? receivedAt.toMillis() : Date.now();
        await doc.ref.update({ expiresAt: Timestamp.fromMillis(base + OTP_TTL_MS) });
    }
    console.log(`  set expiresAt on ${missing.length} documents`);
}

async function migrateEmailAccounts() {
    const legacy = await db.collection("email_accounts").get();
    console.log(`email_accounts: ${legacy.size} documents`);
    if (legacy.empty) return;

    const key = process.env.IMAP_ENCRYPTION_KEY;
    if (apply && !key) throw new Error("IMAP_ENCRYPTION_KEY is required with --apply");

    let copied = 0, alreadyBound = 0, orphaned = 0;
    for (const doc of legacy.docs) {
        const account = doc.data();
        if (!account.user_id || !account.email || !account.password) {
            orphaned++;
            console.log(`  no owner, not copied: ${doc.id} (${account.email || "no email"})`);
            continue;
        }
        const existing = await db.collection("householdotp_emails")
            .where("user_id", "==", account.user_id)
            .where("email", "==", account.email)
            .get();
        if (!existing.empty) {
            alreadyBound++;
            continue;
        }
        copied++;
        console.log(`  ${apply ? "copying" : "would copy"}: ${account.email} -> user ${account.user_id}`);
        if (!apply) continue;
        const password = imapCrypto.isEncrypted(account.password)
            ? account.password
            : imapCrypto.encrypt(account.password, key);
        await db.collection("householdotp_emails").add({
            user_id: account.user_id,
            email: account.email,
            password,
            imap_host: account.imap_host || "imap.gmail.com",
            imap_port: Number(account.imap_port) || 993,
            created_at: account.created_at || new Date(),
        });
    }
    console.log(`  ${copied} to copy, ${alreadyBound} already bound, ${orphaned} without owner`);

    if (apply && deleteLegacy) {
        for (const doc of legacy.docs) await doc.ref.delete();
        console.log(`  deleted ${legacy.size} email_accounts documents`);
    }
}

(async () => {
    console.log(apply ? "Applying changes." : "Dry run: nothing is changed. Add --apply to make the changes.");
    await backfillOtpExpiry();
    await migrateEmailAccounts();
})().catch(err => {
    console.error(err.message);
    process.exit(1);
});
