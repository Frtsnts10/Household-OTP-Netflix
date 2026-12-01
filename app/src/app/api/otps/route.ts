
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId, getUserEmails } from "@/lib/session";
import { otpScope } from "@/lib/household";

const MAX_OTPS = 100;
// Firestore "in" queries accept at most 30 values.
const IN_LIMIT = 30;

// OTPs received by the signed-in user's emails, newest first. Optional ?category= filter.
// A household member gets the owner's OTPs, limited to the categories the owner allows.
export async function GET(req: NextRequest) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const category = new URL(req.url).searchParams.get("category");

    try {
        const scope = await otpScope(userId);
        const emails = await getUserEmails(scope.inboxOwnerId);
        if (emails.length === 0) return NextResponse.json({ message: "success", data: [] });

        // Filtered and sorted in memory so no composite Firestore index is needed.
        const otps = [];
        const now = Date.now();
        for (let i = 0; i < emails.length; i += IN_LIMIT) {
            const snap = await adminDb.collection("netflix_otps")
                .where("receiver_email", "in", emails.slice(i, i + IN_LIMIT))
                .get();
            for (const doc of snap.docs) {
                const data = doc.data();
                // TTL deletion can lag by a day; hide expired OTPs meanwhile.
                if (data.expiresAt && data.expiresAt.toMillis() < now) continue;
                if (category && category !== "Semua" && data.category !== category) continue;
                if (scope.categories && !scope.categories.includes(data.category)) continue;
                const fields = { ...data };
                delete fields.expiresAt;
                otps.push({ id: doc.id, ...fields, received_at: data.received_at?.toDate()?.toISOString() ?? null });
            }
        }
        otps.sort((a, b) => (b.received_at ?? "").localeCompare(a.received_at ?? ""));
        return NextResponse.json({ message: "success", data: otps.slice(0, MAX_OTPS) });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
