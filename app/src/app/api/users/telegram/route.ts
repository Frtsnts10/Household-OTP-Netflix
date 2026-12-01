import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import { decryptImapPassword, encryptImapPassword } from "@/lib/imapCrypto";
import { isMember } from "@/lib/household";
import { sendTelegram } from "@/lib/telegram";

// Telegram notifications for new OTPs (sent by the Cloud Function). The bot token is
// encrypted with the same key as IMAP passwords and never returned to the browser.
// Only inbox owners have them: members see the owner's OTPs and can join the owner's
// Telegram group instead.

const CATEGORIES = ["Household", "Login", "Verifikasi", "Ubah Email", "Reset Password"];

async function ownerOnly() {
    const userId = await getSessionUserId();
    if (!userId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
    if (await isMember(userId)) {
        return { error: NextResponse.json({ error: "Notifikasi Telegram diatur oleh pemilik rumah tangga" }, { status: 403 }) };
    }
    return { userId, ref: adminDb.collection("householdotp_users").doc(userId) };
}

export async function GET() {
    const { ref, error } = await ownerOnly();
    if (error) return error;
    try {
        const telegram = (await ref!.get()).data()?.telegram;
        return NextResponse.json(telegram
            ? { configured: true, chatId: telegram.chatId, categories: telegram.categories ?? [] }
            : { configured: false, chatId: "", categories: ["Household"] });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}

// Saves the settings after a test message gets through. Leave botToken empty to keep
// the stored one.
export async function PUT(req: NextRequest) {
    const { ref, error } = await ownerOnly();
    if (error) return error;
    try {
        const { botToken, chatId, categories } = await req.json();
        if (typeof chatId !== "string" || !chatId.trim()) return NextResponse.json({ error: "Chat ID wajib diisi" }, { status: 400 });
        if (!Array.isArray(categories) || categories.length === 0 || !categories.every(c => CATEGORIES.includes(c))) {
            return NextResponse.json({ error: "Pilih minimal satu kategori" }, { status: 400 });
        }
        const existing = (await ref!.get()).data()?.telegram;
        const newToken = typeof botToken === "string" ? botToken.trim() : "";
        if (!newToken && !existing) return NextResponse.json({ error: "Bot token wajib diisi" }, { status: 400 });

        let encryptedToken = existing?.botToken;
        let plainToken: string;
        if (newToken) {
            try {
                encryptedToken = encryptImapPassword(newToken);
            } catch (err) {
                console.error("Telegram token encryption failed:", errorMessage(err));
                return NextResponse.json({ error: "Server belum dikonfigurasi untuk menyimpan token" }, { status: 500 });
            }
            plainToken = newToken;
        } else {
            plainToken = decryptImapPassword(existing.botToken);
        }

        try {
            await sendTelegram(plainToken, chatId.trim(), "HouseholdOTP terhubung. OTP baru akan dikirim ke chat ini.");
        } catch (err) {
            return NextResponse.json({ error: "Gagal mengirim pesan uji ke Telegram: " + errorMessage(err) }, { status: 400 });
        }
        await ref!.update({ telegram: { botToken: encryptedToken, chatId: chatId.trim(), categories } });
        return NextResponse.json({ success: true });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}

export async function DELETE() {
    const { ref, error } = await ownerOnly();
    if (error) return error;
    try {
        await ref!.update({ telegram: FieldValue.delete() });
        return NextResponse.json({ success: true });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
