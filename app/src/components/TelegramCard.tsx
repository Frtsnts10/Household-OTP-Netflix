"use client";

import { useEffect, useState } from "react";
import { Button, Checkbox, Label } from "@heroui/react";
import { FiSend, FiSave, FiTrash2 } from "react-icons/fi";
import { FormField } from "./FormField";

const CATEGORIES = ["Household", "Login", "Verifikasi", "Ubah Email", "Reset Password"];

type Settings = { configured: boolean; chatId: string; categories: string[] };

// Telegram notifications for new OTPs, sent with the user's own bot.
export function TelegramCard() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [version, setVersion] = useState(0);
  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/users/telegram");
      if (!res.ok || cancelled) return;
      const data: Settings = await res.json();
      setSettings(data);
      setChatId(data.chatId);
      setCategories(data.categories);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [version]);

  if (!settings) return null;

  const save = async () => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch("/api/users/telegram", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botToken: botToken.trim() || undefined, chatId, categories }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan");
      setBotToken("");
      setMessage("Tersimpan. Pesan uji sudah dikirim ke Telegram.");
      setVersion(v => v + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await fetch("/api/users/telegram", { method: "DELETE" });
      setMessage("Notifikasi Telegram dimatikan.");
      setVersion(v => v + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6">
      <h2 className="text-xl font-bold text-white mb-2 flex items-center gap-2"><FiSend className="text-red-500" /> Notifikasi Telegram</h2>
      <p className="text-xs text-neutral-400 mb-4">
        Kirim OTP baru langsung ke chat atau grup Telegram keluarga. Buat bot lewat <span className="font-mono">@BotFather</span>, tambahkan bot ke grup, lalu isi token bot dan Chat ID grup. {settings.configured ? "Status: aktif." : "Status: belum aktif."}
      </p>
      <div className="flex flex-col gap-4">
        <FormField
          type="password"
          label="Bot Token"
          placeholder={settings.configured ? "Tersimpan. Isi hanya untuk mengganti" : "123456:ABC-DEF..."}
          autoComplete="off"
          value={botToken}
          onChange={setBotToken}
        />
        <FormField label="Chat ID" placeholder="Contoh: -1001234567890" autoComplete="off" value={chatId} onChange={setChatId} />
        <div role="group" aria-label="Kategori notifikasi Telegram" className="flex flex-wrap gap-3">
          {CATEGORIES.map(cat => (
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
        {error && <p className="text-red-500 text-xs font-medium">{error}</p>}
        {message && <p role="status" className="text-green-500 text-xs font-medium">{message}</p>}
        <div className="flex gap-2 justify-end">
          {settings.configured && (
            <Button variant="ghost" isPending={busy} onPress={remove} className="rounded-xl text-neutral-400">
              <FiTrash2 /> Matikan
            </Button>
          )}
          <Button
            variant="danger"
            isPending={busy}
            isDisabled={!chatId.trim() || categories.length === 0 || (!settings.configured && !botToken.trim())}
            onPress={save}
            className="rounded-xl"
          >
            <FiSave /> Simpan & kirim pesan uji
          </Button>
        </div>
      </div>
    </div>
  );
}
