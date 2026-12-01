import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import { otpScope } from "@/lib/household";

// "Cek Sekarang": writing householdotp_sync_requests/{inboxOwnerId} triggers the syncNow
// Cloud Function, which checks that user's inboxes at once. Household members request a
// check of their owner's inboxes. One request per minute per inbox owner, so the IMAP
// servers are not hammered.
const COOLDOWN_MS = 60 * 1000;

async function requestRef(userId: string) {
    const { inboxOwnerId } = await otpScope(userId);
    return adminDb.collection("householdotp_sync_requests").doc(inboxOwnerId);
}

function describe(data: FirebaseFirestore.DocumentData | undefined) {
    if (!data) return { status: "idle", requestedAt: null, finishedAt: null, retryAfter: 0 };
    const requestedAt = data.requestedAt.toMillis();
    return {
        status: data.status as string,
        requestedAt: new Date(requestedAt).toISOString(),
        finishedAt: data.finishedAt ? data.finishedAt.toDate().toISOString() : null,
        retryAfter: Math.max(0, Math.ceil((requestedAt + COOLDOWN_MS - Date.now()) / 1000)),
    };
}

export async function GET() {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
        return NextResponse.json(describe((await (await requestRef(userId)).get()).data()));
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}

export async function POST() {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
        const ref = await requestRef(userId);
        const result = await adminDb.runTransaction(async tx => {
            const current = describe((await tx.get(ref)).data());
            if (current.retryAfter > 0) return { blocked: true as const, current };
            const data = { requestedAt: Timestamp.now(), status: "pending", requestedBy: userId, finishedAt: null };
            tx.set(ref, data);
            return { blocked: false as const, current: describe(data) };
        });
        if (result.blocked) {
            return NextResponse.json(
                { ...result.current, error: `Tunggu ${result.current.retryAfter} detik sebelum cek lagi` },
                { status: 429, headers: { "Retry-After": String(result.current.retryAfter) } },
            );
        }
        return NextResponse.json(result.current);
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
