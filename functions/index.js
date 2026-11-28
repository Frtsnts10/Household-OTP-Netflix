const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const admin = require("firebase-admin");
const { ImapFlow } = require("imapflow");
const simpleParser = require("mailparser").simpleParser;
const imapCrypto = require("./imapCrypto");

// Same key as the app's IMAP_ENCRYPTION_KEY. Set with: firebase functions:secrets:set IMAP_ENCRYPTION_KEY
const imapEncryptionKey = defineSecret("IMAP_ENCRYPTION_KEY");

admin.initializeApp();
const db = admin.firestore();

exports.checkEmails = onSchedule({ schedule: "* * * * *", secrets: [imapEncryptionKey] }, async (event) => {
    console.log('[Cron] Checking all email accounts...');
    
    try {
        // The app saves bound emails to "householdotp_emails"; "email_accounts" is the
        // older collection name, still read so accounts stored there keep working.
        const snapshots = await Promise.all([
            db.collection("householdotp_emails").get(),
            db.collection("email_accounts").get(),
        ]);

        const key = imapEncryptionKey.value();

        // The same address can be bound by several users; check each inbox once.
        const accountsByEmail = new Map();
        for (const snapshot of snapshots) {
            for (const doc of snapshot.docs) {
                const account = doc.data();
                if (!account.email || !account.password) continue;

                let password;
                try {
                    if (imapCrypto.isEncrypted(account.password)) {
                        password = imapCrypto.decrypt(account.password, key);
                    } else {
                        // Saved before encryption was added: encrypt it in place.
                        password = account.password;
                        await doc.ref.update({ password: imapCrypto.encrypt(password, key) });
                    }
                } catch (err) {
                    console.error(`[Cron] Cannot use stored password for ${account.email}:`, err.message);
                    continue;
                }

                if (!accountsByEmail.has(account.email)) {
                    accountsByEmail.set(account.email, { ...account, password });
                }
            }
        }
        const accounts = [...accountsByEmail.values()];
        if (accounts.length === 0) {
            console.log('[Cron] No email accounts registered.');
            return;
        }

        // Process all accounts concurrently
        await Promise.allSettled(accounts.map(account => 
            checkEmailAccount(account.email, account.password, account.imap_host, account.imap_port)
        ));
    } catch (err) {
        console.error('[Cron] Error fetching email accounts:', err.message);
    }
});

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
                const envelope = msg.envelope;
                const fromAddress = envelope.from && envelope.from[0] ? envelope.from[0].address : '';
                const fromName = envelope.from && envelope.from[0] ? envelope.from[0].name : '';
                
                if (!fromAddress.toLowerCase().includes('netflix') && !(fromName && fromName.toLowerCase().includes('netflix'))) {
                    continue; 
                }
                
                const parsed = await simpleParser(msg.source);
                const subject = (parsed.subject || '').toLowerCase();
                const body = parsed.text || parsed.html || '';

                let category = 'Lainnya';
                if (subject.includes('kode akses sementara') || subject.includes('temporary access') || subject.includes('household')) {
                    category = 'Household';
                } else if (subject.includes('kode masukmu') || subject.includes('sign-in code') || subject.includes('sign in')) {
                    category = 'Login';
                } else if (subject.includes('kode verifikasi') || subject.includes('verification code') || subject.includes('verify')) {
                    category = 'Verifikasi';
                } else if (subject.includes('ubah email') || subject.includes('update email') || subject.includes('change email')) {
                    category = 'Ubah Email';
                } else if (subject.includes('reset password') || subject.includes('lupa sandi') || subject.includes('forgot password') || subject.includes('atur ulang sandi') || subject.includes('reset sandi')) {
                    category = 'Reset Password';
                }

                if (category) {
                    let otpCode = null;
                    const codeMatch = body.match(/\b\d{4,6}\b/);
                    if (codeMatch) {
                        otpCode = codeMatch[0];
                    } else {
                        const linkMatch = body.match(/https?:\/\/[^\s\])"'>]+/);
                        if (linkMatch) {
                            otpCode = linkMatch[0];
                            if (category === 'Lainnya' && (otpCode.includes('phonenumber') || otpCode.includes('verify'))) {
                                category = 'Verifikasi';
                            }
                        }
                    }

                    if (otpCode) {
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
                                category,
                                otp_code: otpCode,
                                receiver_email: email,
                                received_at: admin.firestore.FieldValue.serverTimestamp(),
                                is_read: false
                            });
                            console.log(`[IMAP - ${email}] Saved OTP: ${category} - ${otpCode}`);
                        } else {
                            console.log(`[IMAP - ${email}] Skipping duplicate OTP/Link`);
                        }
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
    } catch (err) {
        console.error(`[IMAP Error - ${email}]:`, err.message);
    }
};
