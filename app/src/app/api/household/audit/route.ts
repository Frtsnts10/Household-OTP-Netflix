import { HouseholdError, isMember } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";
import { listAudit } from "@/lib/audit";

// Access history of the signed-in owner's OTPs (members' and their own).
export async function GET() {
    return householdRoute(async userId => {
        if (await isMember(userId)) throw new HouseholdError("Hanya pemilik yang bisa melihat riwayat akses", 403);
        return { data: await listAudit(userId) };
    });
}
