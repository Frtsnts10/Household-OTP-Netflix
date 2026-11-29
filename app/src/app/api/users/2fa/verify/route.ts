
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import { RATE_LIMITS, getRetryAfter, recordAttempt, tooManyRequests } from "@/lib/rateLimit";
import speakeasy from "speakeasy";

export async function POST(req: NextRequest) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const retryAfter = await getRetryAfter(RATE_LIMITS.twoFactor, userId);
    if (retryAfter > 0) return tooManyRequests(retryAfter);

    try {
        const { token } = await req.json();
        if (typeof token !== "string" || !token) return NextResponse.json({ error: "Kode wajib diisi" }, { status: 400 });

        const docRef = adminDb.collection("householdotp_users").doc(userId);
        const docSnap = await docRef.get();
        if (!docSnap.exists) return NextResponse.json({ error: "User not found" }, { status: 404 });

        const secret = docSnap.data()?.two_factor_secret;
        if (!secret) return NextResponse.json({ error: "2FA not configured" }, { status: 400 });

        const verified = speakeasy.totp.verify({ secret, encoding: 'base32', token, window: 1 });
        if (verified) {
            await docRef.update({ two_factor_enabled: true });
            return NextResponse.json({ success: true, message: "2FA diaktifkan" });
        } else {
            await recordAttempt(RATE_LIMITS.twoFactor, userId);
            return NextResponse.json({ error: "Kode token salah atau sudah kedaluwarsa" }, { status: 400 });
        }
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
