import { getServerSession } from "next-auth";
import { authOptions } from "@/app/api/auth/[...nextauth]/route";

// Id of the signed-in user, or undefined. API routes must take the user from here,
// never from a userId sent by the browser.
export async function getSessionUserId(): Promise<string | undefined> {
    const session = await getServerSession(authOptions);
    return (session?.user as { id?: string } | undefined)?.id;
}

// Email addresses bound to a user; OTPs are visible only for these.
export async function getUserEmails(userId: string): Promise<string[]> {
    const { adminDb } = await import("@/lib/firebaseAdmin");
    const snap = await adminDb.collection("householdotp_emails").where("user_id", "==", userId).get();
    return snap.docs.map(doc => doc.data().email).filter(Boolean);
}
