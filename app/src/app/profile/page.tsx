"use client";

import { useState, useEffect } from "react";
import type { Session } from "next-auth";
import { useSession, signOut } from "next-auth/react";
import { FiUser, FiLock, FiArrowLeft, FiSave, FiMail, FiTrash2, FiPlus, FiShield, FiCheckCircle, FiKey } from "react-icons/fi";
import { motion } from "framer-motion";
import Link from "next/link";
import Image from "next/image";
import { Modal, Button, Checkbox, Label } from "@heroui/react";
import { AuditCard, EmailStatus, FormField, HouseholdCard, TelegramCard, type HouseholdInfo } from "@/components";
import type { EmailHealth } from "@/lib/emailHealth";

const ALL_CATEGORIES = ["Semua", "Household", "Login", "Verifikasi", "Ubah Email", "Reset Password"];
const OTHER_CATEGORIES = ["Household", "Login", "Verifikasi", "Ubah Email", "Reset Password"];

type EmailAccount = EmailHealth & {
  id: string;
  email: string;
  imap_host?: string;
};

export default function ProfilePage() {
  const { data: session } = useSession();
  // The form starts from the session's values, so it renders only once the session exists.
  if (!session?.user) return <div className="min-h-screen bg-[#0a0a0a]" />;
  return <ProfileForm key={session.user.id} user={session.user} />;
}

function ProfileForm({ user }: { user: Session["user"] }) {
  const { update } = useSession();

  const [username, setUsername] = useState(user.username || "");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [prefLoading, setPrefLoading] = useState(false);
  const [preferences, setPreferences] = useState<string[]>(user.preferences?.length ? user.preferences : ALL_CATEGORIES);

  // Email state
  const [emails, setEmails] = useState<EmailAccount[]>([]);
  // Bumped to reload the email list.
  const [emailsVersion, setEmailsVersion] = useState(0);
  const [newEmail, setNewEmail] = useState("");
  const [newAppPassword, setNewAppPassword] = useState("");
  const [newImapHost, setNewImapHost] = useState("imap.gmail.com");
  const [newImapPort, setNewImapPort] = useState("993");
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState("");

  // Modal State
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [emailToDelete, setEmailToDelete] = useState<string | null>(null);
  // "Perbarui App Password" modal
  const [emailToUpdate, setEmailToUpdate] = useState<EmailAccount | null>(null);
  const [updatedPassword, setUpdatedPassword] = useState("");
  const [updateError, setUpdateError] = useState("");
  const [updateLoading, setUpdateLoading] = useState(false);

  // 2FA State
  const [is2FAModalOpen, setIs2FAModalOpen] = useState(false);
  const [qrCodeData, setQrCodeData] = useState("");
  const [twoFactorPin, setTwoFactorPin] = useState("");
  const [is2FAEnabled, setIs2FAEnabled] = useState(Boolean(user.two_factor_enabled));
  const [setupLoading, setSetupLoading] = useState(false);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [setupError, setSetupError] = useState("");

  const userId = user.id;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/emails`);
        if (res.ok && !cancelled) {
          const data = await res.json();
          setEmails(data.data || []);
        }
      } catch {
        console.error("Failed to fetch emails");
      }
    })();
    return () => { cancelled = true; };
  }, [emailsVersion]);

  const fetchEmails = () => setEmailsVersion(v => v + 1);

  // Household role decides whether the IMAP card is shown (members have no inboxes).
  const [household, setHousehold] = useState<HouseholdInfo | null>(null);
  const [householdVersion, setHouseholdVersion] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/household");
        if (res.ok && !cancelled) setHousehold(await res.json());
      } catch {
        console.error("Failed to fetch household");
      }
    })();
    return () => { cancelled = true; };
  }, [householdVersion]);
  const reloadHousehold = () => { setHouseholdVersion(v => v + 1); fetchEmails(); };
  const isMember = household?.role === "member";

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setMessage("");
    setError("");

    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password: password || undefined, preferences })
      });

      const data = await res.json();
      
      if (res.ok) {
        setMessage("Profil berhasil diperbarui. Anda akan dikeluarkan...");
        setTimeout(() => {
          signOut({ callbackUrl: "/login" });
        }, 2000);
      } else {
        setError(data.error || "Gagal memperbarui profil");
      }
    } catch {
      setError("Terjadi kesalahan jaringan");
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdatePreferences = async () => {
    setPrefLoading(true);
    try {
      const res = await fetch(`/api/users/${userId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, preferences })
      });

      if (res.ok) {
        await update({ preferences });
        alert("Preferensi Tampilan berhasil disimpan!");
      } else {
        alert("Gagal menyimpan preferensi");
      }
    } catch {
      alert("Terjadi kesalahan jaringan");
    } finally {
      setPrefLoading(false);
    }
  };

  const handleAddEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailLoading(true);
    setEmailError("");

    try {
      const res = await fetch(`/api/emails`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          email: newEmail.trim(), 
          password: newAppPassword.trim(), 
          imap_host: newImapHost.trim(), 
          imap_port: newImapPort.trim() 
        })
      });

      const data = await res.json();
      if (res.ok) {
        setNewEmail("");
        setNewAppPassword("");
        setNewImapHost("imap.gmail.com");
        setNewImapPort("993");
        fetchEmails();
        alert("Bind successfully! Email siap digunakan.");
      } else {
        setEmailError(data.error || "Gagal menambah email");
      }
    } catch {
      setEmailError("Kesalahan jaringan");
    } finally {
      setEmailLoading(false);
    }
  };

  const handleDeleteEmail = async () => {
    if (!emailToDelete) return;
    try {
      const res = await fetch(`/api/emails/${emailToDelete}`, { method: "DELETE" });
      if (res.ok) {
        fetchEmails();
        setIsDeleteOpen(false);
      }
    } catch {
      console.error("Failed to delete email");
    }
  };

  const handleUpdateAppPassword = async () => {
    if (!emailToUpdate) return;
    setUpdateLoading(true);
    setUpdateError("");
    try {
      const res = await fetch(`/api/emails/${emailToUpdate.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: updatedPassword.trim() })
      });
      const data = await res.json();
      if (res.ok) {
        setEmailToUpdate(null);
        fetchEmails();
      } else {
        setUpdateError(data.error || "Gagal memperbarui sandi aplikasi");
      }
    } catch {
      setUpdateError("Kesalahan jaringan");
    } finally {
      setUpdateLoading(false);
    }
  };

  const handleToggleCategory = (cat: string, checked: boolean) => {
    if (cat === "Semua") {
      setPreferences(checked ? ALL_CATEGORIES : []);
    } else {
      let newPrefs: string[];
      if (checked) {
        newPrefs = [...preferences, cat];
        const allOthersChecked = OTHER_CATEGORIES.every(c => newPrefs.includes(c));
        if (allOthersChecked && !newPrefs.includes("Semua")) {
          newPrefs.push("Semua");
        }
      } else {
        newPrefs = preferences.filter(p => p !== cat && p !== "Semua");
      }
      setPreferences(newPrefs);
    }
  };

  const handleGenerate2FA = async () => {
    setSetupLoading(true);
    setSetupError("");
    try {
      const res = await fetch('/api/users/2fa/generate', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setQrCodeData(data.qr_code);
        setIs2FAModalOpen(true);
      } else {
        setSetupError(data.error || 'Gagal memulai setup 2FA');
      }
    } catch {
      setSetupError('Kesalahan jaringan');
    } finally {
      setSetupLoading(false);
    }
  };

  const handleVerify2FA = async (tokenOverride?: string) => {
    const pin = typeof tokenOverride === "string" ? tokenOverride : twoFactorPin;
    setVerifyLoading(true);
    setSetupError("");
    try {
      const res = await fetch('/api/users/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: pin })
      });
      const data = await res.json();
      if (res.ok) {
        setIs2FAEnabled(true);
        setIs2FAModalOpen(false);
        setTwoFactorPin("");
        await update({ two_factor_enabled: true });
        alert("2FA berhasil diaktifkan!");
      } else {
        setSetupError(data.error || 'Kode tidak valid');
      }
    } catch {
      setSetupError('Kesalahan jaringan');
    } finally {
      setVerifyLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4 py-12">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-3xl flex flex-col gap-8"
      >
        <div>
          <Link href="/" className="inline-flex items-center gap-2 text-neutral-400 hover:text-white transition-colors mb-6 text-sm">
            <FiArrowLeft /> Kembali ke Dashboard
          </Link>
          
          <div className="text-center">
            <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-linear-to-r from-red-500 to-red-700 mb-2">
              Pengaturan Sistem
            </h1>
            <p className="text-neutral-400">Kelola kredensial login dan email Netflix Anda</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Ubah Profil */}
          <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6">
            <h2 className="text-xl font-bold text-white mb-6">Profil Login</h2>
            <form onSubmit={handleUpdate} className="flex flex-col gap-4">
              <FormField
                isRequired
                label="Username Baru"
                placeholder="Masukkan username"
                autoComplete="username"
                icon={<FiUser className="shrink-0" />}
                value={username}
                onChange={setUsername}
              />

              <FormField
                type="password"
                label="Password Baru"
                placeholder="Kosongkan jika tak diubah"
                autoComplete="new-password"
                icon={<FiLock className="shrink-0" />}
                value={password}
                onChange={setPassword}
              />

              {error && <p className="text-red-500 text-xs font-medium">{error}</p>}
              {message && <p className="text-green-500 text-xs font-medium">{message}</p>}

              <Button 
                type="submit" 
                variant="secondary"
                isPending={isLoading}
                className="w-full font-semibold bg-neutral-800 hover:bg-neutral-700 text-white h-12 rounded-xl transition-all mt-2"
              >
                {!isLoading && <FiSave />}
                {isLoading ? "Menyimpan..." : "Simpan Profil"}
              </Button>
            </form>
          </div>

          {/* Card Email (IMAP) */}
          {isMember ? (
            <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6">
              <h2 className="text-xl font-bold text-white mb-2">Akun Email (IMAP)</h2>
              <p className="text-sm text-neutral-400">Sebagai anggota rumah tangga, OTP diambil dari email pemilik akun. Anda tidak perlu menambah email sendiri.</p>
            </div>
          ) : (
          <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6">
            <h2 className="text-xl font-bold text-white mb-2">Akun Email (IMAP)</h2>
            <p className="text-xs text-neutral-400 mb-6">Tambahkan email yang akan dipantau secara otomatis untuk menangkap OTP Netflix.</p>
            
            <div className="mb-6">
              {emails.length === 0 ? (
                <p className="text-xs text-neutral-500 italic text-center py-4">Belum ada email yang didaftarkan.</p>
              ) : (
                <ul className="space-y-3">
                  {emails.map((email) => (
                    <li key={email.id} className="flex justify-between items-start gap-2 bg-[#050505] border border-white/5 p-3 rounded-xl">
                      <div className="flex items-start gap-3 text-sm text-neutral-300 min-w-0">
                        <FiMail className="text-red-500 mt-1 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-mono break-all">{email.email}</p>
                          <p className="text-[10px] text-neutral-600 font-mono">{email.imap_host || 'imap.gmail.com'}</p>
                          <EmailStatus health={email} />
                          {email.syncStatus === "auth_error" && (
                            <Button
                              size="sm"
                              variant="danger-soft"
                              onPress={() => { setEmailToUpdate(email); setUpdatedPassword(""); setUpdateError(""); }}
                              className="mt-2 rounded-lg"
                            >
                              <FiKey /> Perbarui App Password
                            </Button>
                          )}
                        </div>
                      </div>
                      <Button 
                        isIconOnly
                        variant="ghost"
                        aria-label="Hapus email"
                        onPress={() => {
                          setEmailToDelete(email.id);
                          setIsDeleteOpen(true);
                        }}
                        className="text-neutral-500 hover:text-red-500 rounded-lg transition-colors"
                      >
                        <FiTrash2 />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form onSubmit={handleAddEmail} className="flex flex-col gap-4 pt-4 border-t border-white/5">
              <FormField
                compact
                isRequired
                type="email"
                ariaLabel="Alamat email"
                placeholder="Alamat Email (misal: admin@alflix.com)"
                value={newEmail}
                onChange={setNewEmail}
              />
              <FormField
                compact
                isRequired
                type="password"
                ariaLabel="Sandi aplikasi"
                placeholder="Sandi Aplikasi (App Password)"
                autoComplete="off"
                value={newAppPassword}
                onChange={setNewAppPassword}
              />
              <div className="flex gap-3">
                <FormField
                  compact
                  isRequired
                  ariaLabel="IMAP host"
                  placeholder="IMAP Host (contoh: mail.alflix.com)"
                  value={newImapHost}
                  onChange={setNewImapHost}
                  className="flex-1"
                />
                <FormField
                  compact
                  isRequired
                  type="number"
                  ariaLabel="IMAP port"
                  placeholder="Port (993)"
                  value={newImapPort}
                  onChange={setNewImapPort}
                  className="w-24 shrink-0"
                />
              </div>
              {emailError && <p className="text-red-500 text-xs font-medium">{emailError}</p>}
              <Button 
                type="submit" 
                variant="danger"
                isPending={emailLoading}
                className="w-full font-semibold shadow-lg shadow-red-500/20 h-12 rounded-xl"
              >
                {!emailLoading && <FiPlus />}
                {emailLoading ? "Menambahkan..." : "Tambah Email"}
              </Button>
            </form>
          </div>
          )}
        </div>

        {household && <HouseholdCard key={household.categories.join()} household={household} onChange={reloadHousehold} />}

        {household && !isMember && <TelegramCard />}

        {household && !isMember && <AuditCard />}

        {/* Card Preferensi Tampilan */}
        <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6">
          <h2 className="text-xl font-bold text-white mb-2">Preferensi Tampilan</h2>
          <p className="text-xs text-neutral-400 mb-6">Pilih kategori tab OTP yang ingin diaktifkan di Dashboard. Pengaturan ini akan tersimpan khusus untuk akun ini.</p>
          
          <div role="group" aria-label="Kategori di dashboard" className="flex flex-wrap gap-4 mt-2">
            {ALL_CATEGORIES.map(cat => (
              <Checkbox 
                key={cat}
                isSelected={preferences.includes(cat)}
                onChange={(checked) => handleToggleCategory(cat, checked)}
                className="px-4 py-3 m-0 bg-neutral-900/50 border border-neutral-700/50 rounded-xl hover:border-red-500/30 hover:bg-neutral-800/50 transition-all cursor-pointer w-auto min-w-[120px]"
              >
                <Checkbox.Content className="flex items-center gap-2">
                  <Checkbox.Control>
                    <Checkbox.Indicator />
                  </Checkbox.Control>
                  <Label className={`text-sm font-medium transition-colors cursor-pointer ${preferences.includes(cat) ? 'text-white' : 'text-neutral-500'}`}>
                    {cat}
                  </Label>
                </Checkbox.Content>
              </Checkbox>
            ))}
          </div>
          
          <div className="mt-6 pt-6 border-t border-white/10 flex justify-end">
             <Button 
                onPress={handleUpdatePreferences}
                isPending={prefLoading}
                variant="danger"
                className="font-semibold shadow-lg shadow-red-500/20 px-6 rounded-xl"
              >
                {!prefLoading && <FiSave />}
                {prefLoading ? "Menyimpan..." : "Simpan Preferensi"}
             </Button>
          </div>
        </div>

        {/* Keamanan 2FA */}
        <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl p-6 md:col-span-2">
          <h2 className="text-xl font-bold text-white mb-2">Keamanan (2FA)</h2>
          <p className="text-xs text-neutral-400 mb-6">Tambahkan lapisan keamanan ganda dengan aplikasi Google Authenticator atau Apple Passwords.</p>
          
          <div className="flex flex-col md:flex-row items-center justify-between gap-6 p-6 border border-white/10 rounded-xl bg-[#050505]">
            <div className="flex items-start gap-4">
              <div className={`p-3 rounded-xl ${is2FAEnabled ? 'bg-green-500/20 text-green-500' : 'bg-red-500/20 text-red-500'}`}>
                {is2FAEnabled ? <FiCheckCircle className="text-2xl" /> : <FiShield className="text-2xl" />}
              </div>
              <div>
                <h3 className="text-white font-medium mb-1">
                  {is2FAEnabled ? "2FA Aktif" : "2FA Belum Aktif"}
                </h3>
                <p className="text-sm text-neutral-400 max-w-md">
                  {is2FAEnabled 
                    ? "Akun Anda saat ini terlindungi dengan Autentikasi Dua Faktor. Setiap kali masuk, Anda perlu memasukkan kode."
                    : "Aktifkan 2FA untuk melindungi akun Anda dari akses tidak sah meskipun password Anda bocor."}
                </p>
                {setupError && <p className="text-red-500 text-xs mt-2">{setupError}</p>}
              </div>
            </div>

            {!is2FAEnabled ? (
              <Button 
                variant="danger" 
                onPress={handleGenerate2FA}
                isPending={setupLoading}
                className="w-full md:w-auto font-semibold px-8"
              >
                Aktifkan 2FA
              </Button>
            ) : (
              <Button 
                variant="outline"
                isDisabled
                className="w-full md:w-auto text-neutral-500 border-neutral-800"
              >
                Terkonfigurasi
              </Button>
            )}
          </div>
        </div>
      </motion.div>

      {/* Delete Confirmation Modal */}
      <Modal.Backdrop isOpen={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <Modal.Container>
          <Modal.Dialog className="bg-[#18181b] border border-white/10 text-white">
            <Modal.CloseTrigger className="hover:bg-white/10" />
            <Modal.Header>
              <Modal.Heading>Hapus Email IMAP</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <p className="text-neutral-300">
                Apakah Anda yakin ingin menghapus email ini? OTP Netflix yang masuk ke email ini tidak akan ditangkap lagi oleh sistem.
              </p>
            </Modal.Body>
            <Modal.Footer>
              <Button slot="close" variant="ghost" className="text-neutral-300">
                Batal
              </Button>
              <Button variant="danger" onPress={handleDeleteEmail}>
                Ya, Hapus
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* Update App Password Modal */}
      <Modal.Backdrop isOpen={emailToUpdate !== null} onOpenChange={open => { if (!open) setEmailToUpdate(null); }}>
        <Modal.Container>
          <Modal.Dialog className="bg-[#18181b] border border-white/10 text-white">
            <Modal.CloseTrigger className="hover:bg-white/10" />
            <Modal.Header>
              <Modal.Heading>Perbarui App Password</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="flex flex-col gap-3">
              <p className="text-neutral-300 text-sm">
                Masukkan sandi aplikasi baru untuk <span className="font-mono">{emailToUpdate?.email}</span>. Sandi dicek dengan login IMAP sebelum disimpan, lalu inbox dicek lagi dalam satu menit.
              </p>
              <FormField
                compact
                autoFocus
                type="password"
                ariaLabel="Sandi aplikasi baru"
                placeholder="Sandi Aplikasi (App Password)"
                autoComplete="off"
                value={updatedPassword}
                onChange={setUpdatedPassword}
              />
              {updateError && <p className="text-red-500 text-xs font-medium">{updateError}</p>}
            </Modal.Body>
            <Modal.Footer>
              <Button slot="close" variant="ghost" className="text-neutral-300">
                Batal
              </Button>
              <Button variant="danger" onPress={handleUpdateAppPassword} isPending={updateLoading} isDisabled={!updatedPassword.trim()}>
                Simpan
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>

      {/* 2FA Setup Modal */}
      <Modal.Backdrop isOpen={is2FAModalOpen} onOpenChange={setIs2FAModalOpen} isDismissable={false}>
        <Modal.Container>
          <Modal.Dialog className="bg-[#18181b] border border-white/10 text-white">
            <Modal.Header className="flex flex-col gap-1 text-center items-center">
              <FiShield className="text-4xl text-red-500 mb-2" />
              <Modal.Heading>Konfigurasi 2FA</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="flex flex-col items-center pb-6">
              <p className="text-neutral-300 text-sm text-center mb-4">
                1. Buka aplikasi Google Authenticator atau Apple Passwords.<br/>
                2. Scan QR Code di bawah ini.
              </p>
              {qrCodeData && (
                <div className="bg-white p-4 rounded-xl mb-4">
                  {/* A data: URL from the server; next/image would not optimize it anyway. */}
                  <Image src={qrCodeData} alt="2FA QR Code" width={192} height={192} unoptimized className="w-48 h-48" />
                </div>
              )}
              
              <p className="text-neutral-300 text-sm text-center mb-4">
                3. Masukkan 6-digit PIN yang muncul di aplikasi Anda untuk memverifikasi.
              </p>
              
              <FormField
                compact
                autoFocus
                ariaLabel="Kode 2FA"
                placeholder="Contoh: 123456"
                autoComplete="one-time-code"
                maxLength={6}
                value={twoFactorPin}
                onChange={(val) => {
                  setTwoFactorPin(val);
                  if (val.length === 6) {
                    handleVerify2FA(val);
                  }
                }}
                className="w-[200px] mx-auto"
                inputClassName="text-center tracking-[0.5em] font-mono text-lg"
              />
              
              {setupError && <p className="text-red-500 text-xs mt-2">{setupError}</p>}
            </Modal.Body>
            <Modal.Footer className="flex justify-between">
              <Button slot="close" variant="ghost" className="text-neutral-300">
                Batal
              </Button>
              <Button variant="danger" onPress={() => handleVerify2FA()} isPending={verifyLoading} isDisabled={twoFactorPin.length < 6}>
                Verifikasi & Aktifkan
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </div>
  );
}
