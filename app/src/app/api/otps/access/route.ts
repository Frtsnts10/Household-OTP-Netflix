import { NextRequest, NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { getSessionUserId } from "@/lib/session";
import { AUDIT_ACTIONS, type AuditAction, recordOtpAccess } from "@/lib/audit";

// Called by the dashboard when an OTP is copied or its verification link is opened.
export async function POST(req: NextRequest) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
        const { id, action } = await req.json();
        if (typeof id !== "string" || !id || !AUDIT_ACTIONS.includes(action)) {
            return NextResponse.json({ error: "id and action required" }, { status: 400 });
        }
        if (!(await recordOtpAccess(userId, id, action as AuditAction))) {
            return NextResponse.json({ error: "Not found" }, { status: 404 });
        }
        return NextResponse.json({ success: true });
    } catch (e) { return NextResponse.json({ error: errorMessage(e) }, { status: 500 }); }
}
