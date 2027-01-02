"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { Alert, Badge, Button, Card, EmptyState, Icon, IconLinkButton, LinkButton, Skeleton } from "velune-ui";
import { needsAttention, OtpHero, OtpRow, Splash, type OtpData } from "@/components";
import type { EmailHealth } from "@/lib/emailHealth";

type EmailSummary = EmailHealth & { id: string; email: string };

const CATEGORIES = ["Semua", "Household", "Login", "Verifikasi", "Ubah Email"];
// Older OTPs listed below the newest one until "Tampilkan semua" is pressed.
const HISTORY_LIMIT = 8;

export default function Home() {
  const [otps, setOtps] = useState<OtpData[]>([]);
  const [emails, setEmails] = useState<EmailSummary[]>([]);
  const [showAll, setShowAll] = useState(false);
  // Set for household members: whose OTPs they see, and which categories.
  const [membership, setMembership] = useState<{ ownerUsername: string; categories: string[] } | null>(null);
  // "Cek Sekarang": bumping otpRefresh reloads the OTPs once a manual check finishes.
  const [otpRefresh, setOtpRefresh] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncCooldown, setSyncCooldown] = useState(0);
  const [syncMessage, setSyncMessage] = useState("");
  const [selectedTab, setSelectedTab] = useState("Semua");
  // Tab whose OTPs are currently shown; differs from the active tab while loading.
  const [loadedTab, setLoadedTab] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const { data: session, status: sessionStatus } = useSession();

  const userId = session?.user?.id;
  const userPreferences = session?.user?.preferences;
  const preferred = Array.isArray(userPreferences) && userPreferences.length > 0 ? userPreferences : CATEGORIES;
  // Members only get tabs for the categories the owner shares (the API filters too).
  const visibleCategories = membership
    ? preferred.filter(c => c === "Semua" || membership.categories.includes(c))
    : preferred;
  // Falls back to the first allowed tab when preferences hide the selected one.
  const activeTab = visibleCategories.includes(selectedTab) ? selectedTab : visibleCategories[0];
  const isLoading = loadedTab !== activeTab;

  // Recorded for the access history the owner sees; failures do not matter to the user.
  const logAccess = (id: string, action: "copy" | "open_link") => {
    fetch("/api/otps/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) }).catch(() => {});
  };

  const handleCopy = (id: string, text: string) => {
    logAccess(id, "copy");
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Polls every 10 s. Between full loads (at start and every 6th tick, which also pick
  // up OTPs marked read or expired) it asks only for OTPs newer than the latest one.
  // Nothing is fetched while the browser tab is hidden; showing it fetches at once.
  useEffect(() => {
    if (!userId) return;
    // Ignores responses that arrive after the tab changed.
    let cancelled = false;
    let latest: string | null = null;
    let tick = 0;
    const base = activeTab === "Semua" ? `/api/otps?` : `/api/otps?category=${encodeURIComponent(activeTab)}&`;
    const fetchOtps = async (full: boolean) => {
      try {
        const url = full || !latest ? base : `${base}since=${encodeURIComponent(latest)}`;
        const res = await fetch(url);
        const data = await res.json();
        if (cancelled || !data || !data.data) return;
        const incoming: OtpData[] = data.data;
        if (incoming[0]?.received_at && (!latest || incoming[0].received_at > latest)) latest = incoming[0].received_at;
        if (full || url === base) {
          setOtps(incoming);
        } else if (incoming.length > 0) {
          setOtps(current => [...incoming, ...current.filter(o => !incoming.some(n => n.id === o.id))]);
        }
      } catch (error) {
        console.error("Error fetching OTPs:", error);
      } finally {
        if (!cancelled) setLoadedTab(activeTab);
      }
    };
    fetchOtps(true);
    const interval = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      tick += 1;
      fetchOtps(tick % 6 === 0);
    }, 10000);
    const onVisible = () => { if (document.visibilityState === "visible") fetchOtps(true); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [activeTab, userId, otpRefresh]);

  useEffect(() => {
    if (syncCooldown <= 0) return;
    const timer = setTimeout(() => setSyncCooldown(c => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [syncCooldown]);

  const handleSyncNow = async () => {
    setSyncing(true);
    setSyncMessage("");
    try {
      const res = await fetch("/api/emails/sync", { method: "POST" });
      const data = await res.json();
      setSyncCooldown(data.retryAfter || 0);
      if (!res.ok) {
        setSyncMessage(data.error || "Gagal memulai pengecekan");
        return;
      }
      // The Cloud Function marks the request done; follow it for up to 45 seconds.
      for (let i = 0; i < 22; i++) {
        await new Promise(r => setTimeout(r, 2000));
        const status = await (await fetch("/api/emails/sync")).json();
        if (status.status === "done" || status.status === "error") {
          setSyncMessage(status.status === "done" ? "Inbox sudah dicek." : "Pengecekan gagal, coba lagi nanti.");
          break;
        }
      }
      setOtpRefresh(n => n + 1);
    } catch {
      setSyncMessage("Kesalahan jaringan");
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/household");
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && data.role === "member") setMembership({ ownerUsername: data.ownerUsername, categories: data.categories });
      } catch { /* the note is optional */ }
    })();
    return () => { cancelled = true; };
  }, [userId]);

  // Inbox health for the status badge and warning banner; the Cloud Function updates it once a minute.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/emails");
        if (!res.ok) return;
        const { data } = await res.json();
        if (!cancelled) setEmails(data);
      } catch { /* the status is optional */ }
    };
    load();
    const interval = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [userId]);

  const troubledEmails = emails.filter(needsAttention);
  const lastSync = emails.map(e => e.lastSyncAt ?? "").sort().at(-1);
  // Members and users without an inbox have no connection of their own to report.
  const status = emails.length === 0 ? null
    : syncing ? { label: "Sinkron", tone: "warning", bg: "bg-warning/10" } as const
    : troubledEmails.length > 0 ? { label: "Gangguan", tone: "danger", bg: "bg-danger/10" } as const
    : lastSync ? { label: "Live", tone: "success", bg: "bg-success/10" } as const
    : { label: "Menunggu", tone: "neutral", bg: "" } as const;

  const [latest, ...older] = otps;
  const history = showAll ? older : older.slice(0, HISTORY_LIMIT);
  const otpProps = (otp: OtpData) => ({
    otp,
    copied: copiedId === otp.id,
    onCopy: () => handleCopy(otp.id, otp.otp_code),
    onOpenLink: () => logAccess(otp.id, "open_link"),
  });
  // In the header on wide screens, and under the OTP card (thumb reach) on phones.
  const syncButton = (className: string) => (
    <Button onClick={handleSyncNow} loading={syncing} disabled={syncCooldown > 0} leftIcon={<Icon name="refresh" />} className={className}>
      {syncing ? "Memeriksa inbox..." : syncCooldown > 0 ? `Cek lagi dalam ${syncCooldown} dtk` : "Cek Sekarang"}
    </Button>
  );

  // The first check only: a later session refresh keeps the dashboard on screen.
  if (sessionStatus === "loading" && !session) return <Splash />;

  return (
    <main className="mx-auto max-w-3xl min-h-screen px-4 sm:px-6 py-6 md:py-10 flex flex-col gap-4 md:gap-5">
      <header className="flex items-center gap-3">
        <div className="flex flex-col items-start gap-1.5 md:flex-row md:items-center md:gap-3 mr-auto">
          <h1 className="text-xl md:text-2xl font-extrabold tracking-tight">Household OTP</h1>
          {status && <Badge mono uppercase tone={status.tone} className={status.bg}>● {status.label}</Badge>}
        </div>
        {syncButton("hidden md:inline-flex")}
        <IconLinkButton as={Link} href="/profile" label="Pengaturan">
          <Icon name="settings" />
        </IconLinkButton>
      </header>

      {membership && (
        <p className="text-sm text-muted">
          OTP rumah tangga milik <span className="font-semibold text-ink">{membership.ownerUsername}</span> ({membership.categories.join(", ")})
        </p>
      )}

      {troubledEmails.length > 0 && (
        <div className="text-sm [&>.vl-alert]:bg-danger/5 [&>.vl-alert]:border-danger/25">
          <Alert tone="danger" title={`${troubledEmails.length} email bermasalah: OTP dari email ini tidak tertangkap.`}>
            <div className="mt-1 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
              <ul>
                {troubledEmails.map(e => (
                  <li key={e.id}>
                    <span className="font-mono break-all">{e.email}</span>: {e.syncStatus === "auth_error" ? "login gagal, perbarui App Password" : "gagal terhubung ke server email"}
                  </li>
                ))}
              </ul>
              <LinkButton as={Link} href="/profile" variant="outline" className="shrink-0 self-start">Perbaiki Koneksi</LinkButton>
            </div>
          </Alert>
        </div>
      )}

      {visibleCategories.length > 1 && (
        <div role="group" aria-label="Kategori OTP" className="flex flex-wrap gap-1">
          {visibleCategories.map(cat => (
            <Button
              key={cat}
              variant={activeTab === cat ? "primary" : "ghost"}
              aria-pressed={activeTab === cat}
              onClick={() => { setSelectedTab(cat); setShowAll(false); }}
              className={activeTab === cat ? "" : "text-muted"}
            >
              {cat}
            </Button>
          ))}
        </div>
      )}

      {isLoading ? (
        <Card className="flex flex-col gap-5 md:p-7">
          <Skeleton width={160} height={24} />
          <Skeleton height={80} />
          <Skeleton width={220} height={16} />
        </Card>
      ) : latest ? (
        <OtpHero {...otpProps(latest)} />
      ) : (
        <EmptyState
          size="lg"
          title="Belum ada kode OTP baru dalam 24 jam terakhir"
          description="Minta kode di Netflix, lalu klik Cek Sekarang."
        />
      )}

      {syncButton("md:hidden w-full")}
      {syncMessage && <p role="status" className="text-xs text-muted text-center md:text-right">{syncMessage}</p>}

      {(isLoading || older.length > 0) && (
        <section aria-labelledby="riwayat" className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 id="riwayat" className="font-bold">Riwayat OTP</h2>
            <span className="font-mono text-xs text-muted">24 jam terakhir</span>
          </div>
          <Card className="p-0 overflow-hidden">
            {isLoading ? (
              <div className="flex flex-col gap-4 p-5">
                {[1, 2, 3].map(i => <Skeleton key={i} height={40} />)}
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {history.map(otp => <OtpRow key={otp.id} {...otpProps(otp)} />)}
              </ul>
            )}
          </Card>
          {!isLoading && older.length > history.length && (
            <Button variant="ghost" onClick={() => setShowAll(true)} className="self-center">Tampilkan semua ({older.length})</Button>
          )}
        </section>
      )}

      <p className="flex items-center gap-1.5 font-mono text-[11px] text-muted">
        <Icon name="lock" size={14} />
        IMAP · AES-256-GCM{lastSync && ` · sinkron ${new Date(lastSync).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}`}
      </p>
    </main>
  );
}
