
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import speakeasy from "speakeasy";
import QRCode from "qrcode";

// Starts 2FA setup for the signed-in user. It is enabled only after /2fa/verify.
export async function POST() {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    try {
        const docRef = adminDb.collection("householdotp_users").doc(userId);
        const docSnap = await docRef.get();
        if (!docSnap.exists) return NextResponse.json({ error: "User not found" }, { status: 404 });
        // Replacing the secret of an active 2FA would silently invalidate the user's authenticator.
        if (docSnap.data()?.two_factor_enabled) return NextResponse.json({ error: "2FA sudah aktif" }, { status: 409 });

        const username = docSnap.data()?.username;
        const secret = speakeasy.generateSecret({ name: `HouseholdOTP (${username})` });
        const qrCode = await QRCode.toDataURL(secret.otpauth_url || '');

        await docRef.update({ two_factor_secret: secret.base32 });
        return NextResponse.json({ qr_code: qrCode, secret: secret.base32 });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
