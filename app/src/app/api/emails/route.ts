
import { NextRequest, NextResponse } from "next/server";
import { ImapFlow } from "imapflow";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import { encryptImapPassword } from "@/lib/imapCrypto";

// Returns the signed-in user's emails. The stored IMAP password never leaves the server.
export async function GET() {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const snapshot = await adminDb.collection("householdotp_emails").where("user_id", "==", userId).get();
        const emails = snapshot.docs.map(doc => {
            const { email, imap_host, imap_port } = doc.data();
            return { id: doc.id, email, imap_host, imap_port };
        });
        return NextResponse.json({ data: emails });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}

export async function POST(req: NextRequest) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const { email, password, imap_host, imap_port } = await req.json();
        if (!email || !password) return NextResponse.json({ error: "Missing fields" }, { status: 400 });

        let encryptedPassword: string;
        try {
            encryptedPassword = encryptImapPassword(password);
        } catch (err) {
            console.error("IMAP password encryption failed:", errorMessage(err));
            return NextResponse.json({ error: "Server belum dikonfigurasi untuk menyimpan email" }, { status: 500 });
        }

        const host = (imap_host || 'imap.gmail.com').trim();
        const port = imap_port ? parseInt(imap_port.toString().trim(), 10) : 993;

        // IMAP validation
        const client = new ImapFlow({ host, port, secure: true, auth: { user: email, pass: password }, logger: false });
        await client.connect();
        await client.logout();

        // Save to Firestore
        const newDoc = await adminDb.collection("householdotp_emails").add({
            user_id: userId, email, password: encryptedPassword, imap_host: host, imap_port: port, created_at: new Date()
        });
        return NextResponse.json({ success: true, id: newDoc.id });
    } catch (err) {
        return NextResponse.json({ error: "Gagal login ke server email: " + errorMessage(err) }, { status: 400 });
    }
}
