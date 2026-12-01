import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { getUserEmails } from "@/lib/session";
import { otpScope } from "@/lib/household";

// Who copied an OTP or opened a verification link, and when. Stored per inbox owner so
// the owner sees their members' access too. Entries carry expiresAt for a TTL policy.
const AUDIT = "householdotp_audit";
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const AUDIT_ACTIONS = ["copy", "open_link"] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

// Records an access if the user may see this OTP. Returns false when they may not.
export async function recordOtpAccess(userId: string, otpId: string, action: AuditAction): Promise<boolean> {
    const [otp, scope, user] = await Promise.all([
        adminDb.collection("netflix_otps").doc(otpId).get(),
        otpScope(userId),
        adminDb.collection("householdotp_users").doc(userId).get(),
    ]);
    if (!otp.exists) return false;
    const data = otp.data()!;
    const emails = await getUserEmails(scope.inboxOwnerId);
    if (!emails.includes(data.receiver_email)) return false;
    if (scope.categories && !scope.categories.includes(data.category)) return false;

    await adminDb.collection(AUDIT).add({
        inbox_owner_id: scope.inboxOwnerId,
        user_id: userId,
        username: user.data()?.username ?? null,
        action,
        otp_id: otpId,
        category: data.category,
        receiver_email: data.receiver_email,
        at: Timestamp.now(),
        expiresAt: Timestamp.fromMillis(Date.now() + RETENTION_MS),
    });
    return true;
}

// The latest accesses to an owner's OTPs, newest first.
export async function listAudit(ownerId: string, limit = 50) {
    // Sorted in memory: owner + time ordering would need a composite index.
    const snap = await adminDb.collection(AUDIT).where("inbox_owner_id", "==", ownerId).get();
    return snap.docs
        .map(doc => doc.data())
        .sort((a, b) => b.at.toMillis() - a.at.toMillis())
        .slice(0, limit)
        .map(e => ({
            at: e.at.toDate().toISOString(),
            username: e.username,
            isOwner: e.user_id === ownerId,
            action: e.action as AuditAction,
            category: e.category,
            receiverEmail: e.receiver_email,
        }));
}
