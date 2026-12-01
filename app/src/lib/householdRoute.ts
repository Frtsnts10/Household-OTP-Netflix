import { NextResponse } from "next/server";
import { errorMessage } from "@/lib/errors";
import { HouseholdError } from "@/lib/household";
import { getSessionUserId } from "@/lib/session";

// Runs a household API handler for the signed-in user, mapping HouseholdError to its status.
export async function householdRoute(handler: (userId: string) => Promise<unknown>) {
    const userId = await getSessionUserId();
    if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    try {
        return NextResponse.json((await handler(userId)) ?? { success: true });
    } catch (e) {
        if (e instanceof HouseholdError) return NextResponse.json({ error: e.message }, { status: e.status });
        return NextResponse.json({ error: errorMessage(e) }, { status: 500 });
    }
}
