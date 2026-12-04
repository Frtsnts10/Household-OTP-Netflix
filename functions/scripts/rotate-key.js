#!/usr/bin/env node
// Re-encrypts stored secrets under the current key, after rotating IMAP_ENCRYPTION_KEY.
//
// To rotate:
//   1. Generate a key:  openssl rand -base64 32
//   2. Set IMAP_ENCRYPTION_KEY to "NEW,OLD" in Vercel and in Firebase
//      (firebase functions:secrets:set IMAP_ENCRYPTION_KEY), redeploy both.
//      New values are written with NEW; OLD still decrypts existing ones.
//   3. Run this script with the same "NEW,OLD" value:
//        cd functions
//        GOOGLE_APPLICATION_CREDENTIALS=../app/serviceAccountKey.json \
//        IMAP_ENCRYPTION_KEY="NEW,OLD" node scripts/rotate-key.js           # report only
//        IMAP_ENCRYPTION_KEY="NEW,OLD" node scripts/rotate-key.js --apply   # re-encrypt
//   4. When it reports nothing left under OLD, set IMAP_ENCRYPTION_KEY to "NEW" in both
//      places and redeploy.
//
// Covers householdotp_emails.password and householdotp_users.telegram.botToken. The
// Cloud Function also re-encrypts IMAP passwords as it reads them. Safe to run twice.
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const imapCrypto = require("../imapCrypto");

const apply = process.argv.includes("--apply");
const keys = process.env.IMAP_ENCRYPTION_KEY;

initializeApp();
const db = getFirestore();

async function rotate(collection, read, write) {
    const snap = await db.collection(collection).get();
    let current = 0, rotated = 0, failed = 0;
    for (const doc of snap.docs) {
        const stored = read(doc.data());
        if (!stored) continue;
        if (!imapCrypto.needsRotation(stored, keys)) { current++; continue; }
        try {
            const plain = imapCrypto.isEncrypted(stored) ? imapCrypto.decrypt(stored, keys) : stored;
            if (apply) await doc.ref.update(write(imapCrypto.encrypt(plain, keys)));
            rotated++;
        } catch (err) {
            failed++;
            console.log(`  cannot decrypt ${collection}/${doc.id}: ${err.message}`);
        }
    }
    console.log(`${collection}: ${current} already current, ${rotated} ${apply ? "re-encrypted" : "to re-encrypt"}, ${failed} undecryptable`);
    return failed;
}

(async () => {
    const [current, ...older] = imapCrypto.parseKeys(keys);
    console.log(`${apply ? "Applying." : "Dry run: nothing is changed. Add --apply to re-encrypt."} Current key id ${current.id}; older: ${older.map(k => k.id).join(", ") || "none"}`);
    const failed =
        await rotate("householdotp_emails", d => d.password, v => ({ password: v })) +
        await rotate("householdotp_users", d => d.telegram && d.telegram.botToken, v => ({ "telegram.botToken": v }));
    if (failed) process.exitCode = 1;
})().catch(err => {
    console.error(err.message);
    process.exit(1);
});
