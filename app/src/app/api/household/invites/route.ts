import { createInvite } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";

export async function POST() {
    return householdRoute(userId => createInvite(userId));
}
