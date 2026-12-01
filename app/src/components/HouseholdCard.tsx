"use client";

import { useState } from "react";
import { Button, Checkbox, Label } from "@heroui/react";
import { FiHome, FiCopy, FiCheck, FiTrash2, FiUserPlus, FiLogOut, FiSave } from "react-icons/fi";
import { FormField } from "./FormField";

export type HouseholdInfo = {
  role: "owner" | "member" | "none";
  categories: string[];
  ownerUsername?: string;
  members?: { id: string; username: string; name?: string }[];
  invites: { code: string; expiresAt: string }[];
};

const SHAREABLE_CATEGORIES = ["Household", "Login", "Verifikasi", "Ubah Email", "Reset Password"];

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Terjadi kesalahan");
  return data;
}

// Household sharing on the profile page. `onChange` is called after every change so the
// page can reload whatever depends on the role (members have no IMAP card).
export function HouseholdCard({ household, onChange }: { household: HouseholdInfo; onChange: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [joinCode, setJoinCode] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  // Starts from the saved value; the page remounts the card (key) when that changes.
  const [categories, setCategories] = useState(household.categories);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const copyLink = (code: string) => {
    navigator.clipboard.writeText(`${window.location.origin}/register?invite=${code}`);
    setCopied(code);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6">
      <h2 className="text-xl font-bold text-white mb-2 flex items-center gap-2"><FiHome className="text-red-500" /> Rumah Tangga</h2>

      {household.role === "member" ? (
        <div className="flex flex-col gap-4">
          <p className="text-sm text-neutral-300">
            Anda anggota rumah tangga <span className="font-semibold text-white">{household.ownerUsername}</span>.
            Anda bisa melihat OTP kategori <span className="text-white">{household.categories.join(", ")}</span> dari email miliknya, tanpa bisa mengubah apa pun.
          </p>
          <Button variant="outline" isPending={busy} onPress={() => run(() => send("/api/household/leave", "POST"))} className="self-start rounded-xl text-neutral-300 border-neutral-700">
            <FiLogOut /> Keluar dari rumah tangga
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <p className="text-xs text-neutral-400">
            Undang anggota keluarga agar mereka bisa melihat OTP dari email Anda dengan akun sendiri, tanpa tahu password Anda. Anggota hanya bisa membaca OTP.
          </p>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Kode undangan</h3>
              <Button size="sm" variant="danger" isPending={busy} onPress={() => run(() => send("/api/household/invites", "POST"))} className="rounded-lg">
                <FiUserPlus /> Buat kode
              </Button>
            </div>
            {household.invites.length === 0 ? (
              <p className="text-xs text-neutral-500 italic">Belum ada kode aktif.</p>
            ) : (
              <ul className="space-y-2">
                {household.invites.map(invite => (
                  <li key={invite.code} className="flex items-center justify-between gap-2 bg-[#050505] border border-white/5 p-3 rounded-xl">
                    <div className="min-w-0">
                      <p className="font-mono text-white tracking-widest">{invite.code}</p>
                      <p className="text-[10px] text-neutral-500">Sekali pakai, berlaku sampai {new Date(invite.expiresAt).toLocaleDateString("id-ID")}</p>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <Button isIconOnly size="sm" variant="ghost" aria-label="Salin link undangan" onPress={() => copyLink(invite.code)} className="rounded-lg text-neutral-400">
                        {copied === invite.code ? <FiCheck className="text-green-500" /> : <FiCopy />}
                      </Button>
                      <Button isIconOnly size="sm" variant="ghost" aria-label="Batalkan kode" onPress={() => run(() => send(`/api/household/invites/${invite.code}`, "DELETE"))} className="rounded-lg text-neutral-500 hover:text-red-500">
                        <FiTrash2 />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-white">Anggota</h3>
            {(household.members ?? []).length === 0 ? (
              <p className="text-xs text-neutral-500 italic">Belum ada anggota.</p>
            ) : (
              <ul className="space-y-2">
                {household.members!.map(member => (
                  <li key={member.id} className="flex items-center justify-between bg-[#050505] border border-white/5 p-3 rounded-xl">
                    <p className="text-sm text-neutral-200">{member.name || member.username} <span className="text-neutral-500">@{member.username}</span></p>
                    <Button size="sm" variant="ghost" aria-label={`Keluarkan ${member.username}`} onPress={() => run(() => send(`/api/household/members/${member.id}`, "DELETE"))} className="rounded-lg text-neutral-500 hover:text-red-500">
                      <FiTrash2 /> Keluarkan
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-col gap-3">
            <h3 className="text-sm font-semibold text-white">Kategori yang boleh dilihat anggota</h3>
            <div role="group" aria-label="Kategori untuk anggota" className="flex flex-wrap gap-3">
              {SHAREABLE_CATEGORIES.map(cat => (
                <Checkbox
                  key={cat}
                  isSelected={categories.includes(cat)}
                  onChange={checked => setCategories(checked ? [...categories, cat] : categories.filter(c => c !== cat))}
                  className="px-3 py-2 bg-neutral-900/50 border border-neutral-700/50 rounded-xl cursor-pointer"
                >
                  <Checkbox.Content className="flex items-center gap-2">
                    <Checkbox.Control><Checkbox.Indicator /></Checkbox.Control>
                    <Label className="text-sm text-neutral-300 cursor-pointer">{cat}</Label>
                  </Checkbox.Content>
                </Checkbox>
              ))}
            </div>
            <Button size="sm" variant="secondary" isPending={busy} isDisabled={categories.length === 0} onPress={() => run(() => send("/api/household/settings", "PUT", { memberCategories: categories }))} className="self-end rounded-lg bg-neutral-800 text-white">
              <FiSave /> Simpan kategori anggota
            </Button>
          </div>

          {household.role === "none" && (
            <div className="flex flex-col gap-3 pt-4 border-t border-white/5">
              <h3 className="text-sm font-semibold text-white">Gabung ke rumah tangga lain</h3>
              <p className="text-xs text-neutral-500">Punya kode undangan? Masukkan di sini. Email IMAP Anda harus dihapus dulu.</p>
              <div className="flex gap-2">
                <FormField compact ariaLabel="Kode undangan" placeholder="KODE UNDANGAN" autoComplete="off" value={joinCode} onChange={setJoinCode} className="flex-1" inputClassName="font-mono uppercase" />
                <Button variant="danger" isPending={busy} isDisabled={!joinCode.trim()} onPress={() => run(async () => { await send("/api/household/join", "POST", { code: joinCode }); setJoinCode(""); })} className="rounded-xl">
                  Gabung
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {error && <p role="status" className="text-red-500 text-xs font-medium mt-4">{error}</p>}
    </div>
  );
}
