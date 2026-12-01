"use client";

import { useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { FiActivity } from "react-icons/fi";

type Entry = { at: string; username: string | null; isOwner: boolean; action: "copy" | "open_link"; category: string; receiverEmail: string };

// Owner's view of who copied OTPs or opened verification links from their inboxes.
export function AuditCard() {
  const [entries, setEntries] = useState<Entry[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/household/audit");
      if (res.ok && !cancelled) setEntries((await res.json()).data);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, []);

  if (!entries) return null;
  return (
    <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6">
      <h2 className="text-xl font-bold text-white mb-2 flex items-center gap-2"><FiActivity className="text-red-500" /> Riwayat Akses OTP</h2>
      <p className="text-xs text-neutral-400 mb-4">Siapa yang menyalin kode atau membuka link verifikasi dari email Anda (50 terakhir, disimpan 90 hari).</p>
      {entries.length === 0 ? (
        <p className="text-xs text-neutral-500 italic">Belum ada akses tercatat.</p>
      ) : (
        <ul className="divide-y divide-white/5 text-sm">
          {entries.map((e, i) => (
            <li key={i} className="py-2 flex flex-wrap justify-between gap-x-4 gap-y-1">
              <span className="text-neutral-200">
                <span className="font-semibold">{e.isOwner ? "Anda" : e.username}</span>{" "}
                {e.action === "copy" ? "menyalin kode" : "membuka link"} <span className="text-neutral-400">{e.category}</span>
                <span className="text-neutral-500 font-mono text-xs"> · {e.receiverEmail}</span>
              </span>
              <span className="text-xs text-neutral-500">{formatDistanceToNow(new Date(e.at), { addSuffix: true, locale: localeId })}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
