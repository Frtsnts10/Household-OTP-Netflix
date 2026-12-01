// Overridable so tests can point at a local fake server.
const apiBase = () => process.env.TELEGRAM_API_BASE || "https://api.telegram.org";

// Sends a message with a user's bot. Throws Telegram's own error text on failure.
export async function sendTelegram(botToken: string, chatId: string, text: string): Promise<void> {
    const res = await fetch(`${apiBase()}/bot${botToken}/sendMessage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId, text }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.description || `Telegram HTTP ${res.status}`);
}
