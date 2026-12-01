import { randomBytes } from "crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";

// Household sharing: an owner invites members with a one-time code. A member sees the
// owner's OTPs, read-only and limited to the categories the owner allows, and has no
// inboxes of their own. Membership is stored on the member's user document
// (household_owner_id) and read from Firestore on every request, so removal takes
// effect at once.

const USERS = "householdotp_users";
const INVITES = "householdotp_invites";
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_OPEN_INVITES = 5;
export const DEFAULT_MEMBER_CATEGORIES = ["Household"];
// Unambiguous characters only (no 0/O, 1/I/L), so a code read aloud is typed right.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 10;

export class HouseholdError extends Error {
    constructor(message: string, readonly status = 400) {
        super(message);
    }
}

export type Household =
    | { role: "member"; ownerId: string; ownerUsername: string; categories: string[] }
    | { role: "owner"; members: { id: string; username: string; name?: string }[]; categories: string[] }
    | { role: "none"; categories: string[] };

async function userData(userId: string) {
    const snap = await adminDb.collection(USERS).doc(userId).get();
    if (!snap.exists) throw new HouseholdError("User not found", 404);
    return snap.data()!;
}

function memberCategories(owner: FirebaseFirestore.DocumentData): string[] {
    return Array.isArray(owner.member_categories) ? owner.member_categories : DEFAULT_MEMBER_CATEGORIES;
}

async function listMembers(ownerId: string) {
    const snap = await adminDb.collection(USERS).where("household_owner_id", "==", ownerId).get();
    return snap.docs.map(doc => ({ id: doc.id, username: doc.data().username, name: doc.data().name }));
}

export async function getHousehold(userId: string): Promise<Household> {
    const user = await userData(userId);
    if (user.household_owner_id) {
        const owner = await adminDb.collection(USERS).doc(user.household_owner_id).get();
        if (owner.exists) {
            return { role: "member", ownerId: owner.id, ownerUsername: owner.data()!.username, categories: memberCategories(owner.data()!) };
        }
    }
    const members = await listMembers(userId);
    return members.length > 0
        ? { role: "owner", members, categories: memberCategories(user) }
        : { role: "none", categories: memberCategories(user) };
}

// Whose inboxes this user's dashboard shows, and which categories are allowed
// (null = all). Members see their owner's inboxes.
export async function otpScope(userId: string): Promise<{ inboxOwnerId: string; categories: string[] | null; isMember: boolean }> {
    const household = await getHousehold(userId);
    return household.role === "member"
        ? { inboxOwnerId: household.ownerId, categories: household.categories, isMember: true }
        : { inboxOwnerId: userId, categories: null, isMember: false };
}

export async function isMember(userId: string): Promise<boolean> {
    return Boolean((await userData(userId)).household_owner_id);
}

function newCode(): string {
    const bytes = randomBytes(CODE_LENGTH);
    return Array.from(bytes, b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

export async function listInvites(ownerId: string) {
    const snap = await adminDb.collection(INVITES).where("owner_id", "==", ownerId).get();
    const now = Date.now();
    return snap.docs
        .filter(doc => doc.data().expiresAt.toMillis() > now)
        .map(doc => ({ code: doc.id, expiresAt: doc.data().expiresAt.toDate().toISOString() }));
}

export async function createInvite(ownerId: string) {
    if (await isMember(ownerId)) throw new HouseholdError("Anggota rumah tangga tidak bisa mengundang orang lain", 403);
    if ((await listInvites(ownerId)).length >= MAX_OPEN_INVITES) {
        throw new HouseholdError(`Maksimal ${MAX_OPEN_INVITES} kode undangan aktif`);
    }
    const code = newCode();
    const expiresAt = Timestamp.fromMillis(Date.now() + INVITE_TTL_MS);
    await adminDb.collection(INVITES).doc(code).set({ owner_id: ownerId, created_at: Timestamp.now(), expiresAt });
    return { code, expiresAt: expiresAt.toDate().toISOString() };
}

export async function revokeInvite(ownerId: string, code: string) {
    const ref = adminDb.collection(INVITES).doc(code);
    const snap = await ref.get();
    if (!snap.exists || snap.data()!.owner_id !== ownerId) throw new HouseholdError("Not found", 404);
    await ref.delete();
}

// Whether a code can still be used (for checking it before creating an account).
export async function isValidInvite(rawCode: string): Promise<boolean> {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) return false;
    const snap = await adminDb.collection(INVITES).doc(code).get();
    return snap.exists && snap.data()!.expiresAt.toMillis() > Date.now();
}

// Uses a code to join its owner's household. The code is consumed in the same transaction.
export async function joinHousehold(userId: string, rawCode: string) {
    const code = String(rawCode || "").trim().toUpperCase();
    if (!code) throw new HouseholdError("Kode undangan wajib diisi");

    const emails = await adminDb.collection("householdotp_emails").where("user_id", "==", userId).limit(1).get();
    if (!emails.empty) throw new HouseholdError("Hapus email IMAP Anda dulu sebelum bergabung ke rumah tangga lain");
    if ((await listMembers(userId)).length > 0) throw new HouseholdError("Anda masih punya anggota rumah tangga");

    const inviteRef = adminDb.collection(INVITES).doc(code);
    const userRef = adminDb.collection(USERS).doc(userId);
    return adminDb.runTransaction(async tx => {
        const invite = await tx.get(inviteRef);
        const user = await tx.get(userRef);
        if (!invite.exists || invite.data()!.expiresAt.toMillis() < Date.now()) {
            throw new HouseholdError("Kode undangan tidak valid atau sudah kedaluwarsa");
        }
        const ownerId = invite.data()!.owner_id;
        if (ownerId === userId) throw new HouseholdError("Tidak bisa memakai kode undangan sendiri");
        if (user.data()?.household_owner_id) throw new HouseholdError("Anda sudah menjadi anggota rumah tangga");
        tx.update(userRef, { household_owner_id: ownerId, household_joined_at: Timestamp.now() });
        tx.delete(inviteRef);
        return { ownerId };
    });
}

export async function leaveHousehold(userId: string) {
    await adminDb.collection(USERS).doc(userId).update({ household_owner_id: FieldValue.delete(), household_joined_at: FieldValue.delete() });
}

export async function removeMember(ownerId: string, memberId: string) {
    const member = await adminDb.collection(USERS).doc(memberId).get();
    if (!member.exists || member.data()!.household_owner_id !== ownerId) throw new HouseholdError("Not found", 404);
    await leaveHousehold(memberId);
}

export async function setMemberCategories(ownerId: string, categories: unknown) {
    if (!Array.isArray(categories) || !categories.every(c => typeof c === "string") || categories.length === 0) {
        throw new HouseholdError("Pilih minimal satu kategori");
    }
    if (await isMember(ownerId)) throw new HouseholdError("Hanya pemilik yang bisa mengatur ini", 403);
    await adminDb.collection(USERS).doc(ownerId).update({ member_categories: categories });
}
