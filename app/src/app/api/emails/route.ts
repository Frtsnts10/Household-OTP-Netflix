
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { adminDb } from "@/lib/firebaseAdmin";
import { authOptions } from "../auth/[...nextauth]/route";

// Returns the signed-in user's emails. The stored IMAP password never leaves the server.
export async function GET() {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const snapshot = await adminDb.collection("householdotp_emails").where("user_id", "==", userId).get();
        const emails = snapshot.docs.map(doc => {
            const { email, imap_host, imap_port } = doc.data();
            return { id: doc.id, email, imap_host, imap_port };
        });
        return NextResponse.json({ data: emails });
    } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }); }
}

export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const { email, password, imap_host, imap_port } = await req.json();
        if (!email || !password) return NextResponse.json({ error: "Missing fields" }, { status: 400 });

        const host = (imap_host || 'imap.gmail.com').trim();
        const port = imap_port ? parseInt(imap_port.toString().trim(), 10) : 993;

        // IMAP validation
        const { ImapFlow } = require('imapflow');
        const client = new ImapFlow({ host, port, secure: true, auth: { user: email, pass: password }, logger: false });
        await client.connect();
        await client.logout();

        // Save to Firestore
        const newDoc = await adminDb.collection("householdotp_emails").add({
            user_id: userId, email, password, imap_host: host, imap_port: port, created_at: new Date()
        });
        return NextResponse.json({ success: true, id: newDoc.id });
    } catch (err: any) {
        return NextResponse.json({ error: "Gagal login ke server email: " + err.message }, { status: 400 });
    }
}
