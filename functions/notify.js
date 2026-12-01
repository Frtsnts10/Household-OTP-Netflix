// Telegram notifications for new OTPs. Each user can store their own bot token
// (encrypted like IMAP passwords) and chat id on householdotp_users.telegram:
//   { botToken: "enc:v1:...", chatId: "123", categories: ["Household"] }
const imapCrypto = require("./imapCrypto");

// Overridable so tests can point at a local fake server.
const apiBase = () => process.env.TELEGRAM_API_BASE || "https://api.telegram.org";

function formatMessage({ category, code, receiverEmail }) {
    const isLink = /^https?:\/\//.test(code);
    return [
        `Netflix ${category}`,
        isLink ? `Link: ${code}` : `Kode: ${code}`,
        `Email: ${receiverEmail}`,
    ].join("\n");
}

async function sendTelegram(botToken, chatId, text) {
    const res = await fetch(`${apiBase()}/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.description || `Telegram HTTP ${res.status}`);
}

// Sends a new OTP to every user who bound `receiverEmail` and enabled its category.
// Failures are logged, never thrown: a notification must not stop OTPs being saved.
async function notifyNewOtp(db, key, otp) {
    try {
        const bindings = await db.collection("householdotp_emails").where("email", "==", otp.receiverEmail).get();
        const userIds = [...new Set(bindings.docs.map(doc => doc.data().user_id).filter(Boolean))];
        await Promise.all(userIds.map(async userId => {
            const user = await db.collection("householdotp_users").doc(userId).get();
            const telegram = user.exists && user.data().telegram;
            if (!telegram || !telegram.botToken || !telegram.chatId) return;
            if (!(telegram.categories || []).includes(otp.category)) return;
            try {
                await sendTelegram(imapCrypto.decrypt(telegram.botToken, key), telegram.chatId, formatMessage(otp));
            } catch (err) {
                console.error(`[Telegram] Failed for user ${userId}:`, err.message);
            }
        }));
    } catch (err) {
        console.error("[Telegram] Could not look up recipients:", err.message);
    }
}

module.exports = { formatMessage, notifyNewOtp };
