import { getHousehold, listInvites } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";

// The signed-in user's household: role, members or owner, allowed categories, open invites.
export async function GET() {
    return householdRoute(async userId => {
        const household = await getHousehold(userId);
        return { ...household, invites: household.role === "member" ? [] : await listInvites(userId) };
    });
}
