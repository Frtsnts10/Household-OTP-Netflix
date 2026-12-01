"use client";

import { useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { id as localeId } from "date-fns/locale";
import { motion, AnimatePresence } from "framer-motion";
import { FiMail, FiClock, FiLogOut, FiUser, FiCopy, FiCheck, FiAlertTriangle, FiRefreshCw } from "react-icons/fi";
import { signOut, useSession } from "next-auth/react";
import Link from "next/link";
import { Button } from "@heroui/react";
import { needsAttention } from "@/components";
import type { EmailHealth } from "@/lib/emailHealth";

type EmailSummary = EmailHealth & { id: string; email: string };

type OtpData = {
  id: string;
  category: string;
  otp_code: string;
  received_at: string | null;
  is_read: boolean;
  receiver_email: string;
};

const CATEGORIES = ["Semua", "Household", "Login", "Verifikasi", "Ubah Email"];

export default function Home() {
  const [otps, setOtps] = useState<OtpData[]>([]);
  const [troubledEmails, setTroubledEmails] = useState<EmailSummary[]>([]);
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
  const { data: session } = useSession();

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

  // Inbox health for the warning banner; the Cloud Function updates it once a minute.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch("/api/emails");
        if (!res.ok) return;
        const { data } = await res.json();
        if (!cancelled) setTroubledEmails((data as EmailSummary[]).filter(needsAttention));
      } catch { /* the banner is optional */ }
    };
    load();
    const interval = setInterval(load, 60000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [userId]);

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white p-4 md:p-8 flex flex-col items-center selection:bg-red-500/30">
      <div className="w-full max-w-[1400px]">
        {/* Header Section */}
        <div className="flex justify-end gap-3 w-full mb-8 relative z-50">
          <Link href="/profile">
            <Button variant="ghost" className="rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-300 font-medium text-sm">
              <FiUser /> Profil
            </Button>
          </Link>
          <Button 
            variant="ghost"
            onPress={() => signOut({ callbackUrl: "/login" })}
            className="rounded-full bg-red-500/10 hover:bg-red-500/20 text-red-500 font-medium text-sm"
          >
            <FiLogOut /> Keluar
          </Button>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-col items-center mb-10"
        >
          <h1 className="text-3xl md:text-5xl font-extrabold text-transparent bg-clip-text bg-linear-to-r from-red-500 to-red-700 mb-3 tracking-tight text-center">
            Netflix OTP Center
          </h1>
          <p className="text-neutral-400 text-center max-w-md">
            Pusat manajemen kode akses dan link verifikasi yang tersinkronisasi secara real-time.
          </p>
        </motion.div>

        {membership && (
          <p className="mb-8 text-center text-sm text-neutral-400">
            OTP rumah tangga milik <span className="font-semibold text-white">{membership.ownerUsername}</span> ({membership.categories.join(", ")})
          </p>
        )}

        {troubledEmails.length > 0 && (
          <div role="alert" className="mb-8 mx-auto max-w-2xl flex items-start gap-3 bg-red-500/10 border border-red-500/30 text-red-200 rounded-2xl p-4 text-sm">
            <FiAlertTriangle className="text-red-500 text-lg shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-red-300">
                {troubledEmails.length === 1 ? "1 email bermasalah" : `${troubledEmails.length} email bermasalah`}: OTP dari email ini tidak tertangkap.
              </p>
              <ul className="mt-1 text-red-200/80">
                {troubledEmails.map(e => (
                  <li key={e.id}>
                    <span className="font-mono">{e.email}</span>: {e.syncStatus === "auth_error" ? "login gagal, perbarui App Password" : "gagal terhubung ke server email"}
                  </li>
                ))}
              </ul>
              <Link href="/profile" className="inline-block mt-2 font-semibold text-red-400 hover:text-red-300 underline">Buka Profil</Link>
            </div>
          </div>
        )}

        <div className="flex flex-col items-center gap-2 mb-6">
          <Button
            variant="secondary"
            onPress={handleSyncNow}
            isPending={syncing}
            isDisabled={syncCooldown > 0}
            className="rounded-full bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-medium text-sm"
          >
            {!syncing && <FiRefreshCw />}
            {syncing ? "Memeriksa inbox..." : syncCooldown > 0 ? `Cek lagi dalam ${syncCooldown} dtk` : "Cek Sekarang"}
          </Button>
          {syncMessage && <p role="status" className="text-xs text-neutral-400">{syncMessage}</p>}
        </div>

        {/* Navigation Tabs */}
        <div className="flex justify-center mb-10 w-full px-2">
          <div className="flex flex-wrap justify-center bg-neutral-900/80 backdrop-blur-xl border border-white/10 p-1.5 shadow-2xl rounded-2xl md:rounded-full gap-1 w-full md:w-auto">
            {visibleCategories.map((cat) => (
              <Button
                key={cat}
                variant="ghost"
                onPress={() => setSelectedTab(cat)}
                className={`rounded-full px-4 h-10 md:h-12 font-semibold tracking-wide transition-all duration-300 ${
                  activeTab === cat
                    ? "bg-linear-to-r from-red-600 to-red-700 shadow-red-500/20 text-white shadow-lg"
                    : "bg-transparent text-neutral-400 hover:text-white hover:bg-white/5"
                }`}
              >
                {cat}
              </Button>
            ))}
          </div>
        </div>

        {/* Content Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5 md:gap-6">
          {isLoading ? (
            // Elegant Skeleton Loader
            [1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="bg-neutral-900/40 border border-white/5 backdrop-blur-md rounded-2xl p-6 flex flex-col gap-6">
                <div className="flex justify-between items-center">
                  <div className="w-24 h-7 rounded-full bg-neutral-800 animate-pulse" />
                  <div className="w-20 h-4 rounded-lg bg-neutral-800 animate-pulse" />
                </div>
                <div className="w-full h-16 rounded-2xl bg-neutral-800 animate-pulse" />
              </div>
            ))
          ) : otps.length === 0 ? (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="col-span-full flex flex-col items-center justify-center py-32 text-neutral-500"
            >
              <div className="bg-neutral-900/50 p-6 rounded-full border border-white/5 mb-6">
                <FiMail className="w-12 h-12 opacity-50" />
              </div>
              <p className="text-xl font-medium text-neutral-400">Belum ada OTP yang diterima</p>
              <p className="text-sm text-neutral-600 mt-2">Sistem akan memperbarui secara otomatis saat ada email masuk.</p>
            </motion.div>
          ) : (
            <AnimatePresence mode="popLayout">
              {otps.map((otp) => {
                // received_at is an ISO string with a timezone, or null if the write is still pending.
                const receivedAt = otp.received_at ? new Date(otp.received_at) : null;
                const isExpired = receivedAt !== null && new Date().getTime() - receivedAt.getTime() > 15 * 60 * 1000;
                
                return (
                <motion.div
                  key={otp.id}
                  layout
                  initial={{ opacity: 0, scale: 0.8, filter: "blur(10px)" }}
                  animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
                  exit={{ opacity: 0, scale: 0.8, filter: "blur(10px)" }}
                  transition={{ 
                    duration: 0.4, 
                    type: "spring", 
                    bounce: 0.3 
                  }}
                  className="w-full max-w-sm mx-auto sm:max-w-none"
                >
                  <div 
                    className={`bg-neutral-900/60 border border-white/5 transition-all duration-300 backdrop-blur-xl rounded-2xl p-6 relative overflow-hidden ${isExpired ? 'opacity-60 grayscale hover:opacity-100' : 'hover:border-red-500/30 group hover:shadow-[0_8px_30px_rgb(220,38,38,0.12)] shadow-md'}`}
                  >
                    <div className="flex justify-between items-start mb-6">
                      <div className={`px-3 py-1.5 text-xs font-semibold tracking-wide rounded-full border border-white/5 bg-neutral-800/50 flex items-center gap-2 ${
                        isExpired ? 'text-neutral-500' :
                        otp.category === 'Household' ? 'text-blue-400' :
                        otp.category === 'Login' ? 'text-green-400' :
                        otp.category === 'Verifikasi' ? 'text-yellow-400' :
                        otp.category === 'Ubah Email' ? 'text-red-400' : 'text-neutral-300'
                      }`}>
                        <div className={`w-2 h-2 rounded-full ${isExpired ? 'bg-neutral-600' : 'animate-pulse bg-current'}`} />
                        {otp.category}
                      </div>
                      <div className="flex flex-col items-end gap-1.5 text-neutral-500 text-xs font-medium">
                        {isExpired ? (
                          <span className="text-neutral-500 font-bold text-[10px] uppercase border border-neutral-700 px-1.5 py-0.5 rounded-sm">Kedaluwarsa</span>
                        ) : (
                          <span className="text-green-500/80 font-bold text-[10px] uppercase border border-green-500/30 px-1.5 py-0.5 rounded-sm bg-green-500/10">Aktif</span>
                        )}
                        <div className="flex items-center text-[11px]">
                          <FiClock className="mr-1.5 opacity-70" />
                          {receivedAt ? formatDistanceToNow(receivedAt, { addSuffix: true, locale: localeId }) : "baru saja"}
                        </div>
                      </div>
                    </div>
                    
                    <div className="flex items-center justify-center bg-[#050505] p-5 rounded-2xl border border-white/5 group-hover:border-red-500/20 transition-colors min-h-[96px] overflow-hidden relative">
                      {otp.otp_code.startsWith("http") ? (
                        <a 
                          href={otp.otp_code} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          onClick={() => logAccess(otp.id, "open_link")}
                          className="px-6 py-2.5 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/20 text-blue-400 text-sm font-medium rounded-xl transition-all truncate max-w-full text-center"
                          title={otp.otp_code}
                        >
                          Buka Link Verifikasi
                        </a>
                      ) : (
                        <>
                          <span className={`font-mono font-bold bg-clip-text text-transparent bg-linear-to-br from-white to-neutral-400 text-center transition-all ${copiedId === otp.id ? 'scale-95 opacity-80' : ''} ${otp.otp_code.length > 8 ? 'text-lg md:text-xl tracking-wide break-all' : 'text-3xl tracking-[0.2em]'}`}>
                            {otp.otp_code}
                          </span>
                          <Button
                            isIconOnly
                            variant="ghost"
                            aria-label="Salin Kode"
                            onPress={() => handleCopy(otp.id, otp.otp_code)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-xl bg-neutral-800/90 hover:bg-neutral-700 backdrop-blur-md border border-white/10 text-neutral-300 opacity-0 group-hover:opacity-100 transition-all duration-200 shadow-xl"
                          >
                            {copiedId === otp.id ? <FiCheck className="text-green-500 w-4 h-4" /> : <FiCopy className="w-4 h-4" />}
                          </Button>
                        </>
                      )}
                    </div>
                    <div className="mt-4 text-center">
                      <p className="text-xs text-neutral-600 font-mono select-all truncate px-2">{otp.receiver_email}</p>
                    </div>
                  </div>
                </motion.div>
              )})}
            </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
}
