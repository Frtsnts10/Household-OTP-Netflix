"use client";

import { useEffect, useState } from "react";
import { Button, Card, Checkbox, Icon } from "velune-ui";
import { CardSkeleton } from "./Loading";
import { FormField } from "./FormField";

const CATEGORIES = ["Household", "Login", "Verifikasi", "Ubah Email", "Reset Password"];

type Settings = { configured: boolean; chatId: string; categories: string[] };

// Telegram notifications for new OTPs, sent with the user's own bot.
export function TelegramCard() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [failed, setFailed] = useState(false);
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
      if (!res.ok) throw new Error();
      const data: Settings = await res.json();
      if (cancelled) return;
      setSettings(data);
      setChatId(data.chatId);
      setCategories(data.categories);
    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [version]);

  if (!settings) return failed ? null : <CardSkeleton />;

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
    <Card>
      <h2 className="text-xl font-bold text-ink mb-2 flex items-center gap-2"><span className="text-accent"><Icon name="telegram" /></span> Notifikasi Telegram</h2>
      <p className="text-xs text-muted mb-4">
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
              label={cat}
              checked={categories.includes(cat)}
              onChange={e => setCategories(e.target.checked ? [...categories, cat] : categories.filter(c => c !== cat))}
            />
          ))}
        </div>
        {error && <p className="text-danger text-xs font-medium">{error}</p>}
        {message && <p role="status" className="text-success text-xs font-medium">{message}</p>}
        <div className="flex gap-2 justify-end">
          {settings.configured && (
            <Button variant="ghost" loading={busy} leftIcon={<Icon name="trash" />} onClick={remove}>
              Matikan
            </Button>
          )}
          <Button
            variant="primary"
            loading={busy}
            disabled={!chatId.trim() || categories.length === 0 || (!settings.configured && !botToken.trim())}
            onClick={save}
            leftIcon={<Icon name="save" />}
          >
            Simpan & kirim pesan uji
          </Button>
        </div>
      </div>
    </Card>
  );
}
