"use client";

import { useState, useEffect } from "react";
import type { Session } from "next-auth";
import { useSession, signOut } from "next-auth/react";
import Link from "next/link";
import Image from "next/image";
import { Button, Card, Checkbox, ConfirmDialog, Icon, IconButton, LinkButton, Modal, Skeleton, ThemeToggle } from "velune-ui";
import { AuditCard, CardSkeleton, EmailStatus, FormField, HouseholdCard, Splash, TelegramCard, type HouseholdInfo } from "@/components";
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
  if (!session?.user) return <Splash />;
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
  const [emails, setEmails] = useState<EmailAccount[] | null>(null);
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
      if (!cancelled) setEmails(current => current ?? []);
    })();
    return () => { cancelled = true; };
  }, [emailsVersion]);

  const fetchEmails = () => setEmailsVersion(v => v + 1);

  // Household role decides whether the IMAP card is shown (members have no inboxes).
  const [household, setHousehold] = useState<HouseholdInfo | null>(null);
  // First load only; if it fails the cards that need it stay hidden.
  const [householdLoading, setHouseholdLoading] = useState(true);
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
      if (!cancelled) setHouseholdLoading(false);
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
    <div className="min-h-screen flex justify-center px-4 py-6 md:py-10">
      <div className="w-full max-w-3xl flex flex-col gap-8">
        <div>
          <div className="flex items-center justify-between gap-3 mb-6">
            <LinkButton as={Link} href="/" variant="ghost" leftIcon={<Icon name="arrowLeft" />} className="-ml-3">Dashboard</LinkButton>
            <Button variant="ghost" leftIcon={<Icon name="logout" />} onClick={() => signOut({ callbackUrl: "/login" })}>Keluar</Button>
          </div>
          
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight mb-2">
              Pengaturan
            </h1>
            <p className="text-muted">Kelola kredensial login dan email Netflix Anda</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Ubah Profil */}
          <Card>
            <h2 className="text-xl font-bold text-ink mb-6">Profil Login</h2>
            <form onSubmit={handleUpdate} className="flex flex-col gap-4">
              <FormField
                isRequired
                label="Username Baru"
                placeholder="Masukkan username"
                autoComplete="username"
                value={username}
                onChange={setUsername}
              />

              <FormField
                type="password"
                label="Password Baru"
                placeholder="Kosongkan jika tak diubah"
                autoComplete="new-password"
                value={password}
                onChange={setPassword}
              />

              {error && <p className="text-danger text-xs font-medium">{error}</p>}
              {message && <p className="text-success text-xs font-medium">{message}</p>}

              <Button
                type="submit"
                size="lg"
                fullWidth
                loading={isLoading}
                leftIcon={<Icon name="save" />}
                className="mt-2"
              >
                {isLoading ? "Menyimpan..." : "Simpan Profil"}
              </Button>
            </form>
          </Card>

          {/* Card Email (IMAP) */}
          {householdLoading ? <CardSkeleton /> : isMember ? (
            <Card>
              <h2 className="text-xl font-bold text-ink mb-2">Akun Email (IMAP)</h2>
              <p className="text-sm text-muted">Sebagai anggota rumah tangga, OTP diambil dari email pemilik akun. Anda tidak perlu menambah email sendiri.</p>
            </Card>
          ) : (
          <Card>
            <h2 className="text-xl font-bold text-ink mb-2">Akun Email (IMAP)</h2>
            <p className="text-xs text-muted mb-6">Tambahkan email yang akan dipantau secara otomatis untuk menangkap OTP Netflix.</p>
            
            <div className="mb-6">
              {!emails ? <Skeleton height={72} /> : emails.length === 0 ? (
                <p className="text-xs text-muted italic text-center py-4">Belum ada email yang didaftarkan.</p>
              ) : (
                <ul className="space-y-3">
                  {emails.map((email) => (
                    <li key={email.id} className="flex justify-between items-start gap-2 bg-canvas border border-line p-3 rounded-xl">
                      <div className="flex items-start gap-3 text-sm text-ink min-w-0">
                        <span className="text-muted mt-0.5 shrink-0"><Icon name="mail" /></span>
                        <div className="min-w-0">
                          <p className="font-mono break-all">{email.email}</p>
                          <p className="text-[10px] text-muted font-mono">{email.imap_host || 'imap.gmail.com'}</p>
                          <EmailStatus health={email} />
                          {email.syncStatus === "auth_error" && (
                            <Button
                              size="sm"
                              variant="outline"
                              leftIcon={<Icon name="key" />}
                              onClick={() => { setEmailToUpdate(email); setUpdatedPassword(""); setUpdateError(""); }}
                              className="mt-2 text-danger"
                            >
                              Perbarui App Password
                            </Button>
                          )}
                        </div>
                      </div>
                      <IconButton
                        size="sm"
                        variant="ghost"
                        label="Hapus email"
                        onClick={() => {
                          setEmailToDelete(email.id);
                          setIsDeleteOpen(true);
                        }}
                        className="shrink-0 hover:text-danger"
                      >
                        <Icon name="trash" />
                      </IconButton>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form onSubmit={handleAddEmail} className="flex flex-col gap-4 pt-4 border-t border-line">
              <FormField
                compact
                isRequired
                type="email"
                label="Alamat email"
                placeholder="misal: admin@alflix.com"
                value={newEmail}
                onChange={setNewEmail}
              />
              <FormField
                compact
                isRequired
                type="password"
                label="Sandi aplikasi (App Password)"
                placeholder="xxxx xxxx xxxx xxxx"
                autoComplete="off"
                value={newAppPassword}
                onChange={setNewAppPassword}
              />
              <div className="flex gap-3">
                <FormField
                  compact
                  isRequired
                  label="IMAP host"
                  placeholder="contoh: mail.alflix.com"
                  value={newImapHost}
                  onChange={setNewImapHost}
                  className="flex-1"
                />
                <FormField
                  compact
                  isRequired
                  type="number"
                  label="Port"
                  placeholder="993"
                  value={newImapPort}
                  onChange={setNewImapPort}
                  className="w-24 shrink-0"
                />
              </div>
              {emailError && <p className="text-danger text-xs font-medium">{emailError}</p>}
              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={emailLoading}
                leftIcon={<Icon name="plus" />}
              >
                {emailLoading ? "Menambahkan..." : "Tambah Email"}
              </Button>
            </form>
          </Card>
          )}
        </div>

        {householdLoading && [1, 2, 3].map(i => <CardSkeleton key={i} />)}

        {household && <HouseholdCard key={household.categories.join()} household={household} onChange={reloadHousehold} />}

        {household && !isMember && <TelegramCard />}

        {household && !isMember && <AuditCard />}

        {/* Card Preferensi Tampilan */}
        <Card>
          <div className="flex items-center justify-between gap-3 mb-2">
            <h2 className="text-xl font-bold text-ink">Preferensi Tampilan</h2>
            <ThemeToggle variant="switch" label="Mode gelap" labels={{ light: "Terang", dark: "Gelap", system: "Sistem" }} />
          </div>
          <p className="text-xs text-muted mb-6">Pilih kategori tab OTP yang ingin diaktifkan di Dashboard. Pengaturan ini akan tersimpan khusus untuk akun ini.</p>
          
          <div role="group" aria-label="Kategori di dashboard" className="flex flex-wrap gap-4 mt-2">
            {ALL_CATEGORIES.map(cat => (
              <Checkbox
                key={cat}
                label={cat}
                checked={preferences.includes(cat)}
                onChange={e => handleToggleCategory(cat, e.target.checked)}
              />
            ))}
          </div>
          
          <div className="mt-6 pt-6 border-t border-line flex justify-end">
             <Button
                onClick={handleUpdatePreferences}
                loading={prefLoading}
                variant="primary"
                leftIcon={<Icon name="save" />}
              >
                {prefLoading ? "Menyimpan..." : "Simpan Preferensi"}
             </Button>
          </div>
        </Card>

        {/* Keamanan 2FA */}
        <Card className="md:col-span-2">
          <h2 className="text-xl font-bold text-ink mb-2">Keamanan (2FA)</h2>
          <p className="text-xs text-muted mb-6">Tambahkan lapisan keamanan ganda dengan aplikasi Google Authenticator atau Apple Passwords.</p>
          
          <div className="flex flex-col md:flex-row items-center justify-between gap-6 p-6 border border-line rounded-xl bg-canvas">
            <div className="flex items-start gap-4">
              <div className={`p-3 rounded-xl ${is2FAEnabled ? 'bg-success/10 text-success' : 'bg-accent-soft text-accent'}`}>
                {is2FAEnabled ? <Icon name="success" size={28} /> : <Icon name="shield" size={28} />}
              </div>
              <div>
                <h3 className="text-ink font-medium mb-1">
                  {is2FAEnabled ? "2FA Aktif" : "2FA Belum Aktif"}
                </h3>
                <p className="text-sm text-muted max-w-md">
                  {is2FAEnabled 
                    ? "Akun Anda saat ini terlindungi dengan Autentikasi Dua Faktor. Setiap kali masuk, Anda perlu memasukkan kode."
                    : "Aktifkan 2FA untuk melindungi akun Anda dari akses tidak sah meskipun password Anda bocor."}
                </p>
                {setupError && <p className="text-danger text-xs mt-2">{setupError}</p>}
              </div>
            </div>

            {!is2FAEnabled ? (
              <Button
                variant="primary"
                onClick={handleGenerate2FA}
                loading={setupLoading}
                className="w-full md:w-auto"
              >
                Aktifkan 2FA
              </Button>
            ) : (
              <Button
                variant="outline"
                disabled
                className="w-full md:w-auto"
              >
                Terkonfigurasi
              </Button>
            )}
          </div>
        </Card>
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmDialog
        open={isDeleteOpen}
        onClose={() => setIsDeleteOpen(false)}
        onConfirm={handleDeleteEmail}
        title="Hapus Email IMAP"
        description="Apakah Anda yakin ingin menghapus email ini? OTP Netflix yang masuk ke email ini tidak akan ditangkap lagi oleh sistem."
        confirmLabel="Ya, Hapus"
        cancelLabel="Batal"
        danger
      />

      {/* Update App Password Modal */}
      <Modal
        open={emailToUpdate !== null}
        onClose={() => setEmailToUpdate(null)}
        title="Perbarui App Password"
        closeLabel="Tutup"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setEmailToUpdate(null)}>Batal</Button>
            <Button variant="primary" onClick={handleUpdateAppPassword} loading={updateLoading} disabled={!updatedPassword.trim()}>
              Simpan
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-ink text-sm">
            Masukkan sandi aplikasi baru untuk <span className="font-mono">{emailToUpdate?.email}</span>. Sandi dicek dengan login IMAP sebelum disimpan, lalu inbox dicek lagi dalam satu menit.
          </p>
          {emailToUpdate && (
            <FormField
              compact
              autoFocus
              type="password"
              label="Sandi aplikasi baru"
              placeholder="Sandi Aplikasi (App Password)"
              autoComplete="off"
              value={updatedPassword}
              onChange={setUpdatedPassword}
            />
          )}
          {updateError && <p className="text-danger text-xs font-medium">{updateError}</p>}
        </div>
      </Modal>

      {/* 2FA Setup Modal */}
      <Modal
        open={is2FAModalOpen}
        onClose={() => setIs2FAModalOpen(false)}
        title="Konfigurasi 2FA"
        closeLabel="Tutup"
        footer={
          <div className="flex justify-between gap-2">
            <Button variant="ghost" onClick={() => setIs2FAModalOpen(false)}>Batal</Button>
            <Button variant="primary" onClick={() => handleVerify2FA()} loading={verifyLoading} disabled={twoFactorPin.length < 6}>
              Verifikasi & Aktifkan
            </Button>
          </div>
        }
      >
        <div className="flex flex-col items-center">
          <p className="text-ink text-sm text-center mb-4">
            1. Buka aplikasi Google Authenticator atau Apple Passwords.<br/>
            2. Scan QR Code di bawah ini.
          </p>
          {qrCodeData && (
            <div className="bg-white p-4 rounded-xl mb-4">
              {/* A data: URL from the server; next/image would not optimize it anyway. */}
              <Image src={qrCodeData} alt="2FA QR Code" width={192} height={192} unoptimized className="w-48 h-48" />
            </div>
          )}

          <p className="text-ink text-sm text-center mb-4">
            3. Masukkan 6-digit PIN yang muncul di aplikasi Anda untuk memverifikasi.
          </p>

          {is2FAModalOpen && (
            <FormField
              compact
              autoFocus
              label="Kode 2FA"
              placeholder="123456"
              autoComplete="one-time-code"
              maxLength={6}
              value={twoFactorPin}
              onChange={(val) => {
                setTwoFactorPin(val);
                if (val.length === 6) {
                  handleVerify2FA(val);
                }
              }}
              className="w-[200px] mx-auto [&_input]:text-center [&_input]:tracking-[0.5em] [&_input]:font-mono [&_input]:text-lg"
            />
          )}

          {setupError && <p className="text-danger text-xs mt-2">{setupError}</p>}
        </div>
      </Modal>
    </div>
  );
}
