
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import bcrypt from "bcryptjs";
import { isValidInvite, joinHousehold } from "@/lib/household";
import { RATE_LIMITS, getClientIp, getRetryAfter, recordAttempt, tooManyRequests } from "@/lib/rateLimit";

export async function POST(req: NextRequest) {
    const ip = getClientIp(req.headers);
    const retryAfter = await getRetryAfter(RATE_LIMITS.register, ip);
    if (retryAfter > 0) return tooManyRequests(retryAfter);
    await recordAttempt(RATE_LIMITS.register, ip);

    try {
        // role is never taken from the request: anyone can call this route.
        const { username, password, name, inviteCode } = await req.json();
        if (typeof username !== "string" || !username.trim()) {
            return NextResponse.json({ error: "Username wajib diisi" }, { status: 400 });
        }
        if (typeof password !== "string" || password.length < 6) {
            return NextResponse.json({ error: "Password minimal 6 karakter" }, { status: 400 });
        }
        const cleanUsername = username.trim();
        // An optional household invite; checked first so a wrong code creates no account.
        const hasInvite = typeof inviteCode === "string" && inviteCode.trim() !== "";
        if (hasInvite && !(await isValidInvite(inviteCode))) {
            return NextResponse.json({ error: "Kode undangan tidak valid atau sudah kedaluwarsa" }, { status: 400 });
        }

        const existing = await adminDb.collection("householdotp_users").where("username", "==", cleanUsername).get();
        if (!existing.empty) return NextResponse.json({ error: "Username sudah terdaftar" }, { status: 400 });

        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = await adminDb.collection("householdotp_users").add({
            username: cleanUsername, password: hashedPassword,
            name: (typeof name === "string" && name.trim()) || cleanUsername, role: 'user',
            household_only: false, preferences: '["Semua", "Household", "Login", "Verifikasi", "Ubah Email"]',
            two_factor_enabled: false
        });

        if (hasInvite) {
            try {
                await joinHousehold(newUser.id, inviteCode);
            } catch (e) {
                // The account exists; the user can still join from the profile page.
                return NextResponse.json({ message: "User registered", userId: newUser.id, inviteError: errorMessage(e) });
            }
        }
        return NextResponse.json({ message: "User registered", userId: newUser.id });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
