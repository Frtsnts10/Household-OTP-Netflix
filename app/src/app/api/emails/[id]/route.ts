
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { adminDb } from "@/lib/firebaseAdmin";
import { authOptions } from "../../auth/[...nextauth]/route";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as { id?: string } | undefined)?.id;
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
    } catch (e: any) { return NextResponse.json({ error: e.message }, { status: 500 }); }
}
