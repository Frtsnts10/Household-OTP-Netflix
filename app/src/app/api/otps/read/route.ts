
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId, getUserEmails } from "@/lib/session";
import { isMember } from "@/lib/household";

export async function POST(req: NextRequest) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const { id } = await req.json();
        if (typeof id !== "string" || !id) return NextResponse.json({ error: "id required" }, { status: 400 });

        // Members see the owner's OTPs read-only, and have no inboxes of their own.
        if (await isMember(userId)) return NextResponse.json({ error: "Not found" }, { status: 404 });
        const docRef = adminDb.collection("netflix_otps").doc(id);
        const docSnap = await docRef.get();
        const emails = await getUserEmails(userId);
        if (!docSnap.exists || !emails.includes(docSnap.data()?.receiver_email)) {
            return NextResponse.json({ error: "Not found" }, { status: 404 });
        }
        await docRef.update({ is_read: true });
        return NextResponse.json({ success: true });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
