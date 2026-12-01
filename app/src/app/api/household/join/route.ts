import { NextRequest } from "next/server";
import { HouseholdError, joinHousehold } from "@/lib/household";
import { householdRoute } from "@/lib/householdRoute";
import { RATE_LIMITS, getRetryAfter, recordAttempt } from "@/lib/rateLimit";

// Failed attempts are rate-limited so invite codes cannot be guessed.
export async function POST(req: NextRequest) {
    const { code } = await req.json().catch(() => ({}));
    return householdRoute(async userId => {
        const retryAfter = await getRetryAfter(RATE_LIMITS.householdJoin, userId);
        if (retryAfter > 0) throw new HouseholdError(`Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil(retryAfter / 60)} menit.`, 429);
        try {
            return await joinHousehold(userId, code);
        } catch (e) {
            if (e instanceof HouseholdError && e.message.startsWith("Kode undangan tidak valid")) {
                await recordAttempt(RATE_LIMITS.householdJoin, userId);
            }
            throw e;
        }
    });
}
