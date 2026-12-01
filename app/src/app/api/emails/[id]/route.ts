
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import { encryptImapPassword } from "@/lib/imapCrypto";
import { verifyImapLogin } from "@/lib/imap";

// Owner's email document, or null when it is missing or someone else's (same answer,
// so ids cannot be probed).
async function ownEmail(id: string, userId: string) {
    const ref = adminDb.collection("householdotp_emails").doc(id);
    const snap = await ref.get();
    return snap.exists && snap.data()?.user_id === userId ? { ref, data: snap.data()! } : null;
}

// Replaces the app password after checking it with a real IMAP login. Clears the sync
// error, which also lifts a pause, so the next scheduled run checks the inbox again.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const { id } = await params;
        const own = await ownEmail(id, userId);
        if (!own) return NextResponse.json({ error: "Not found" }, { status: 404 });

        const { password } = await req.json();
        if (typeof password !== "string" || !password.trim()) {
            return NextResponse.json({ error: "Sandi aplikasi wajib diisi" }, { status: 400 });
        }
        let encrypted: string;
        try {
            encrypted = encryptImapPassword(password.trim());
        } catch (err) {
            console.error("IMAP password encryption failed:", errorMessage(err));
            return NextResponse.json({ error: "Server belum dikonfigurasi untuk menyimpan email" }, { status: 500 });
        }
        try {
            await verifyImapLogin(own.data.imap_host || "imap.gmail.com", Number(own.data.imap_port) || 993, own.data.email, password.trim());
        } catch (err) {
            return NextResponse.json({ error: "Gagal login ke server email: " + errorMessage(err) }, { status: 400 });
        }

        await own.ref.update({ password: encrypted, lastSyncStatus: null, lastErrorMessage: null, consecutiveFailures: 0 });
        return NextResponse.json({ success: true });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const { id } = await params;
        const own = await ownEmail(id, userId);
        if (!own) return NextResponse.json({ error: "Not found" }, { status: 404 });
        await own.ref.delete();
        return NextResponse.json({ success: true });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
