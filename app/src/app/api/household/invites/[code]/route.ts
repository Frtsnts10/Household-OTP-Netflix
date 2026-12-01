import { NextRequest } from "next/server";
import { revokeInvite } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
    const { code } = await params;
    return householdRoute(userId => revokeInvite(userId, code));
}
