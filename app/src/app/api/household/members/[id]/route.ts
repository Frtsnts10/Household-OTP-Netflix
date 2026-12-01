import { NextRequest } from "next/server";
import { removeMember } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    return householdRoute(userId => removeMember(userId, id));
}
