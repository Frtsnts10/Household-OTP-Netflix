import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { adminDb } from "@/lib/firebaseAdmin";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";

// Updates the signed-in user's username, password and/or preferences.
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  if (id !== userId) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const { username, password, preferences } = await req.json();
    const update: Record<string, unknown> = {};

    if (username !== undefined) {
      if (typeof username !== "string" || !username.trim()) {
        return NextResponse.json({ error: "Username wajib diisi" }, { status: 400 });
      }
      const name = username.trim();
      const taken = await adminDb.collection("householdotp_users").where("username", "==", name).get();
      if (taken.docs.some(doc => doc.id !== userId)) {
        return NextResponse.json({ error: "Username sudah terdaftar" }, { status: 400 });
      }
      update.username = name;
    }

    if (password) {
      if (typeof password !== "string" || password.length < 6) {
        return NextResponse.json({ error: "Password minimal 6 karakter" }, { status: 400 });
      }
      update.password = await bcrypt.hash(password, 10);
    }

    if (preferences !== undefined) {
      if (!Array.isArray(preferences) || !preferences.every(p => typeof p === "string")) {
        return NextResponse.json({ error: "Preferensi tidak valid" }, { status: 400 });
      }
      update.preferences = JSON.stringify(preferences);
    }

    if (Object.keys(update).length > 0) {
      await adminDb.collection("householdotp_users").doc(userId).update(update);
    }
    return NextResponse.json({ success: true, message: "Profile updated" });
  } catch (e) {
    return NextResponse.json({ error: errorMessage(e) }, { status: 500 });
  }
}
