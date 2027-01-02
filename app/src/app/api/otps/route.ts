
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId, getUserEmails } from "@/lib/session";
import { otpScope } from "@/lib/household";
import { Timestamp } from "firebase-admin/firestore";

const MAX_OTPS = 100;
// Firestore "in" queries accept at most 30 values.
const IN_LIMIT = 30;

// OTPs received by the signed-in user's emails, newest first. Optional ?category= filter.
// A household member gets the owner's OTPs, limited to the categories the owner allows.
// ?since=<ISO time> returns only OTPs received after it, for cheap incremental polling.
export async function GET(req: NextRequest) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const params = new URL(req.url).searchParams;
    const category = params.get("category");
    const sinceMs = params.get("since") ? Date.parse(params.get("since")!) : NaN;
    const since = Number.isNaN(sinceMs) ? null : Timestamp.fromMillis(sinceMs);

    try {
        const scope = await otpScope(userId);
        const emails = await getUserEmails(scope.inboxOwnerId);
        if (emails.length === 0) return NextResponse.json({ message: "success", data: [] });

        // Categories and expiry are filtered, and results sorted, in memory.
        const otps = [];
        const now = Date.now();
        for (let i = 0; i < emails.length; i += IN_LIMIT) {
            const snap = await queryOtps(emails.slice(i, i + IN_LIMIT), since);
            for (const doc of snap.docs) {
                const data = doc.data();
                if (since && !(data.received_at && data.received_at.toMillis() > since.toMillis())) continue;
                // TTL deletion can lag by a day; hide expired OTPs meanwhile.
                if (data.expiresAt && data.expiresAt.toMillis() < now) continue;
                if (category && category !== "Semua" && data.category !== category) continue;
                if (scope.categories && !scope.categories.includes(data.category)) continue;
                const fields = { ...data };
                delete fields.expiresAt;
                otps.push({
                    id: doc.id, ...fields,
                    received_at: data.received_at?.toDate()?.toISOString() ?? null,
                    expires_at: data.expiresAt?.toDate()?.toISOString() ?? null,
                    receiver_email: scope.isMember ? maskEmail(data.receiver_email) : data.receiver_email,
                });
            }
        }
        otps.sort((a, b) => (b.received_at ?? "").localeCompare(a.received_at ?? ""));
        return NextResponse.json({ message: "success", data: otps.slice(0, MAX_OTPS) });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}

// Household members see whose inbox a code came from, not the full address: b***@gmail.com.
function maskEmail(email: string) {
    return email.replace(/^(.).*(?=@)/, "$1***");
}

// OTPs for some inboxes, only those received after `since` when given. That narrower
// query needs the composite index in firestore.indexes.json; until it is deployed,
// Firestore refuses it (FAILED_PRECONDITION) and every OTP is read instead.
async function queryOtps(emails: string[], since: Timestamp | null) {
    const base = adminDb.collection("netflix_otps").where("receiver_email", "in", emails);
    if (!since) return base.get();
    try {
        return await base.where("received_at", ">", since).get();
    } catch (e) {
        if ((e as { code?: number }).code !== 9) throw e;
        console.warn("netflix_otps index missing; deploy firestore.indexes.json");
        return base.get();
    }
}
