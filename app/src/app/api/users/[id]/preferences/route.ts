
import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import { parsePreferences } from "@/lib/preferences";

async function authorize(params: Promise<{ id: string }>) {
    const userId = await getSessionUserId();
    if (!userId) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
    const { id } = await params;
    if (id !== userId) return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
    return { userId };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { userId, error } = await authorize(params);
    if (error) return error;
    try {
        const doc = await adminDb.collection("householdotp_users").doc(userId).get();
        if (!doc.exists) return NextResponse.json({ error: "Not found" }, { status: 404 });
        return NextResponse.json({ preferences: parsePreferences(doc.data()?.preferences) });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { userId, error } = await authorize(params);
    if (error) return error;
    try {
        const { preferences } = await req.json();
        if (!Array.isArray(preferences) || !preferences.every(p => typeof p === "string")) {
            return NextResponse.json({ error: "Preferensi tidak valid" }, { status: 400 });
        }
        await adminDb.collection("householdotp_users").doc(userId).update({ preferences: JSON.stringify(preferences) });
        return NextResponse.json({ success: true, message: "Profile updated" });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
