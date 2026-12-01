import type { DocumentData } from "firebase-admin/firestore";

// Must match AUTH_FAILURE_LIMIT in functions/health.js, which pauses polling.
export const AUTH_FAILURE_LIMIT = 5;

export type SyncStatus = "ok" | "auth_error" | "connection_error" | "pending";

export type EmailHealth = {
    syncStatus: SyncStatus;
    lastSyncAt: string | null;
    lastErrorMessage: string | null;
    consecutiveFailures: number;
    // Polling stopped after repeated login failures, until the app password is updated.
    paused: boolean;
};

// The sync fields the Cloud Function writes on a householdotp_emails document.
export function emailHealth(data: DocumentData): EmailHealth {
    const syncStatus: SyncStatus = ["ok", "auth_error", "connection_error"].includes(data.lastSyncStatus) ? data.lastSyncStatus : "pending";
    const consecutiveFailures = Number(data.consecutiveFailures) || 0;
    return {
        syncStatus,
        lastSyncAt: data.lastSyncAt?.toDate?.().toISOString() ?? null,
        lastErrorMessage: data.lastErrorMessage ?? null,
        consecutiveFailures,
        paused: syncStatus === "auth_error" && consecutiveFailures >= AUTH_FAILURE_LIMIT,
    };
}
