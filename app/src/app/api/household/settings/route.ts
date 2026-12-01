import { NextRequest } from "next/server";
import { setMemberCategories } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";

// Which OTP categories members may see.
export async function PUT(req: NextRequest) {
    const { memberCategories } = await req.json().catch(() => ({}));
    return householdRoute(userId => setMemberCategories(userId, memberCategories));
}
