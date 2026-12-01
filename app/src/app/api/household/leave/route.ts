import { leaveHousehold } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";

export async function POST() {
    return householdRoute(userId => leaveHousehold(userId));
}
