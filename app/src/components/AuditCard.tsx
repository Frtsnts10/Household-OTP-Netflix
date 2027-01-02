"use client";

import { useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { Card, Icon } from "velune-ui";
import { CardSkeleton } from "./Loading";

type Entry = { at: string; username: string | null; isOwner: boolean; action: "copy" | "open_link"; category: string; receiverEmail: string };

// Owner's view of who copied OTPs or opened verification links from their inboxes.
export function AuditCard() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/household/audit");
      if (!res.ok) throw new Error();
      const { data } = await res.json();
      if (!cancelled) setEntries(data);
    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, []);

  if (!entries) return failed ? null : <CardSkeleton />;
  return (
    <Card>
      <h2 className="text-xl font-bold text-ink mb-2 flex items-center gap-2"><span className="text-accent"><Icon name="activity" /></span> Riwayat Akses OTP</h2>
      <p className="text-xs text-muted mb-4">Siapa yang menyalin kode atau membuka link verifikasi dari email Anda (50 terakhir, disimpan 90 hari).</p>
      {entries.length === 0 ? (
        <p className="text-xs text-muted italic">Belum ada akses tercatat.</p>
      ) : (
        <ul className="divide-y divide-line text-sm">
          {entries.map((e, i) => (
            <li key={i} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-1">
              <span className="text-ink">
                <span className="font-semibold">{e.isOwner ? "Anda" : e.username}</span>{" "}
                {e.action === "copy" ? "menyalin kode" : "membuka link"} <span className="text-muted">{e.category}</span>
                <span className="text-muted font-mono text-xs"> · {e.receiverEmail}</span>
              </span>
              <span className="text-xs text-muted">{formatDistanceToNow(new Date(e.at), { addSuffix: true, locale: localeId })}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
