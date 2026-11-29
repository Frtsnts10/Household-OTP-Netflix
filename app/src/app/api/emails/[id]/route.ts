
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const { id } = await params;
        const docRef = adminDb.collection("householdotp_emails").doc(id);
        const docSnap = await docRef.get();
        // Same response for "missing" and "someone else's" so ids can't be probed.
        if (!docSnap.exists || docSnap.data()?.user_id !== userId) {
            return NextResponse.json({ error: "Not found" }, { status: 404 });
        }
        await docRef.delete();
        return NextResponse.json({ success: true });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
