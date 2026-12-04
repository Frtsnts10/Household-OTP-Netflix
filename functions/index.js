const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onDocumentWritten } = require("firebase-functions/v2/firestore");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { ImapFlow } = require("imapflow");
const simpleParser = require("mailparser").simpleParser;
const imapCrypto = require("./imapCrypto");
const { findParser } = require("./parsers");
const health = require("./health");
const { notifyNewOtp } = require("./notify");

// Same key as the app's IMAP_ENCRYPTION_KEY. Set with: firebase functions:secrets:set IMAP_ENCRYPTION_KEY
const imapEncryptionKey = defineSecret("IMAP_ENCRYPTION_KEY");

initializeApp();
const db = getFirestore();

// OTPs are only useful briefly; a Firestore TTL policy on netflix_otps.expiresAt deletes them.
const OTP_TTL_MS = 24 * 60 * 60 * 1000;

exports.checkEmails = onSchedule({ schedule: "* * * * *", secrets: [imapEncryptionKey] }, async (event) => {
    console.log('[Cron] Checking all email accounts...');
    try {
        // Legacy "email_accounts" documents are moved here by scripts/migrate-legacy-data.js.
        const snapshot = await db.collection("householdotp_emails").get();
        await syncInboxes(snapshot.docs, imapEncryptionKey.value());
    } catch (err) {
        console.error('[Cron] Error fetching email accounts:', err.message);
    }
});

// "Cek Sekarang": the app writes householdotp_sync_requests/{userId} with a new
// requestedAt; that user's inboxes are checked at once instead of at the next minute.
exports.syncNow = onDocumentWritten({ document: "householdotp_sync_requests/{userId}", secrets: [imapEncryptionKey] }, async (event) => {
    const before = event.data && event.data.before && event.data.before.data();
    const after = event.data && event.data.after && event.data.after.data();
    // Only a new request starts a sync; this function's own status update also triggers it.
    if (!after || (before && before.requestedAt && before.requestedAt.isEqual(after.requestedAt))) return;

    const userId = event.params.userId;
    const ref = db.collection("householdotp_sync_requests").doc(userId);
    try {
        const snapshot = await db.collection("householdotp_emails").where("user_id", "==", userId).get();
        await syncInboxes(snapshot.docs, imapEncryptionKey.value());
        await ref.update({ status: "done", finishedAt: FieldValue.serverTimestamp() });
    } catch (err) {
        console.error(`[SyncNow] Failed for user ${userId}:`, err.message);
        await ref.update({ status: "error", finishedAt: FieldValue.serverTimestamp() });
    }
});

// Checks the inboxes of the given householdotp_emails documents once each.
async function syncInboxes(docs, key) {
    // The same address can be bound by several users; check each inbox once.
    const accountsByEmail = new Map();
    for (const doc of docs) {
        const account = doc.data();
        if (!account.email || !account.password) continue;

        let password;
        try {
            password = imapCrypto.isEncrypted(account.password) ? imapCrypto.decrypt(account.password, key) : account.password;
            // Plain text (saved before encryption), the v1 format, or an older key after
            // rotation: store it again under the current key.
            if (imapCrypto.needsRotation(account.password, key)) {
                await doc.ref.update({ password: imapCrypto.encrypt(password, key) });
            }
        } catch (err) {
            console.error(`[Sync] Cannot use stored password for ${account.email}:`, err.message);
            continue;
        }

        // Every document for the address gets the sync status, so each user sees it.
        const existing = accountsByEmail.get(account.email);
        if (existing) existing.refs.push(doc.ref);
        else accountsByEmail.set(account.email, { ...account, password, refs: [doc.ref] });
    }
    const accounts = [...accountsByEmail.values()];
    if (accounts.length === 0) {
        console.log('[Sync] No email accounts to check.');
        return;
    }

    // Process all accounts concurrently
    await Promise.allSettled(accounts.map(async account => {
        if (health.shouldSkip(account)) {
            console.log(`[Sync] Paused after repeated login failures: ${account.email}`);
            return;
        }
        const result = await checkEmailAccount(account.email, account.password, account.imap_host, account.imap_port);
        const update = health.healthUpdate(result);
        await Promise.all(account.refs.map(ref => ref.update(update)));
    }));
}

const checkEmailAccount = async (email, password, imap_host, imap_port) => {
    const client = new ImapFlow({
        host: imap_host || 'imap.gmail.com',
        port: parseInt(imap_port || '993', 10),
        secure: true,
        auth: {
            user: email,
            pass: password
        },
        logger: false
    });

    client.on('error', err => {
        console.error(`[IMAP Client Error - ${email}]:`, err.message);
    });

    try {
        await client.connect();
        let lock = await client.getMailboxLock('INBOX');
        try {
            // imapflow cannot run other commands while a fetch is streaming, so the
            // processed messages are marked as seen after the loop.
            const processedUids = [];
            const messages = client.fetch({ seen: false }, { uid: true, source: true, envelope: true });
            
            for await (let msg of messages) {
                const sender = msg.envelope.from && msg.envelope.from[0] ? msg.envelope.from[0] : {};
                const parser = findParser({ fromAddress: sender.address || '', fromName: sender.name || '' });
                if (!parser) continue;

                const parsed = await simpleParser(msg.source);
                const result = parser.parse({ subject: parsed.subject || '', body: parsed.text || parsed.html || '' });

                if (result) {
                    const { category, code: otpCode } = result;
                    // Check for recent duplicate
                    const twoHoursAgo = new Date();
                    twoHoursAgo.setHours(twoHoursAgo.getHours() - 2);

                    // Equality filters only (no composite index needed); the time window is checked here.
                    const existingOtps = await db.collection("netflix_otps")
                        .where("receiver_email", "==", email)
                        .where("otp_code", "==", otpCode)
                        .get();
                    const isRecentDuplicate = existingOtps.docs.some(doc => {
                        const receivedAt = doc.data().received_at;
                        return receivedAt && receivedAt.toDate() > twoHoursAgo;
                    });

                    if (!isRecentDuplicate) {
                        await db.collection("netflix_otps").add({
                            service: parser.service,
                            category,
                            otp_code: otpCode,
                            receiver_email: email,
                            received_at: FieldValue.serverTimestamp(),
                            is_read: false,
                            expiresAt: Timestamp.fromMillis(Date.now() + OTP_TTL_MS)
                        });
                        console.log(`[IMAP - ${email}] Saved OTP: ${category} - ${otpCode}`);
                        await notifyNewOtp(db, imapEncryptionKey.value(), { category, code: otpCode, receiverEmail: email });
                    } else {
                        console.log(`[IMAP - ${email}] Skipping duplicate OTP/Link`);
                    }
                }

                processedUids.push(msg.uid);
            }

            if (processedUids.length > 0) {
                await client.messageFlagsAdd(processedUids, ['\\Seen'], { uid: true });
            }
        } finally {
            lock.release();
        }
        await client.logout();
        return { status: "ok" };
    } catch (err) {
        console.error(`[IMAP Error - ${email}]:`, err.message);
        return {
            status: health.classifyError(err),
            message: health.sanitizeMessage(err.responseText || err.message, [password]),
        };
    }
};
