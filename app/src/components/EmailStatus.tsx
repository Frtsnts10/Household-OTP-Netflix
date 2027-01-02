"use client";

import { formatDistanceToNow } from "date-fns";
import { id as localeId } from "date-fns/locale";
import type { EmailHealth } from "@/lib/emailHealth";

// One line describing an inbox's last sync, as returned by GET /api/emails.
export function EmailStatus({ health }: { health: EmailHealth }) {
  const when = health.lastSyncAt ? formatDistanceToNow(new Date(health.lastSyncAt), { addSuffix: true, locale: localeId }) : null;
  switch (health.syncStatus) {
    case "ok":
      return <p className="text-[11px] text-success">● Tersinkron {when}</p>;
    case "auth_error":
      return (
        <div className="text-[11px] text-danger">
          <p>● {health.paused ? "Dijeda: login gagal berulang kali" : "Login gagal"} ({when})</p>
          {health.lastErrorMessage && <p className="text-muted break-all">{health.lastErrorMessage}</p>}
        </div>
      );
    case "connection_error":
      return (
        <div className="text-[11px] text-warning">
          <p>● Gagal terhubung ({when})</p>
          {health.lastErrorMessage && <p className="text-muted break-all">{health.lastErrorMessage}</p>}
        </div>
      );
    default:
      return <p className="text-[11px] text-muted">● Belum dicek</p>;
  }
}

// Whether an inbox needs the user's attention (shown as a dashboard banner).
export function needsAttention(health: EmailHealth): boolean {
  return health.syncStatus === "auth_error" || (health.syncStatus === "connection_error" && health.consecutiveFailures >= 3);
}
