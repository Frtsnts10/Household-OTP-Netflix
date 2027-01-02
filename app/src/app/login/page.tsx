"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";

import { Alert, Button, Card, Icon } from "velune-ui";
import { FormField } from "@/components";
import Link from "next/link";

function LoginContent() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorToken, setTwoFactorToken] = useState("");
  const [show2FA, setShow2FA] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRegistered = searchParams.get("registered") === "true";

  const handleLogin = async (e?: React.FormEvent, token?: string) => {
    if (e) e.preventDefault();
    setIsLoading(true);
    setError("");

    const payload: Record<string, string | boolean> = {
      redirect: false,
      username,
      password,
    };

    if (show2FA) {
      payload.twoFactorToken = token || twoFactorToken;
    }

    const res = await signIn("credentials", payload);

    if (res?.error) {
      if (res.error === "2FA_REQUIRED") {
        setShow2FA(true);
        setError(""); // Clear error for step 2
      } else if (res.error === "INVALID_2FA_CODE") {
        setError("Kode 2FA tidak valid");
      } else if (res.error.startsWith("TOO_MANY_ATTEMPTS:")) {
        const minutes = Math.ceil(Number(res.error.split(":")[1]) / 60);
        setError(`Terlalu banyak percobaan gagal. Coba lagi dalam ${minutes} menit.`);
      } else {
        setError("Username atau password salah");
      }
      setIsLoading(false);
    } else {
      router.push("/");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <Card size="lg">
          <div>
            <div className="mb-6">
              <span className="mb-4 flex size-12 items-center justify-center rounded-xl bg-accent-soft text-accent"><Icon name="shield" size={24} /></span>
              <h1 className="text-2xl font-extrabold tracking-tight mb-2">Masuk ke Household OTP</h1>
              <p className="text-sm text-muted">
                {show2FA ? "Akun Anda dilindungi 2FA. Masukkan 6 digit kode dari aplikasi Authenticator." : "Silakan masuk untuk melihat kode OTP."}
              </p>
              {isRegistered && !show2FA && (
                <p className="mt-2 text-success text-sm font-medium">Pendaftaran berhasil! Silakan masuk.</p>
              )}
              {searchParams.get("inviteFailed") && !show2FA && (
                <p className="mt-1 text-warning text-sm">Kode undangan gagal dipakai. Gabung lewat halaman Pengaturan setelah masuk.</p>
              )}
            </div>
            <form onSubmit={handleLogin} className="flex flex-col gap-6">
              
                {!show2FA ? (
                  <div className="flex flex-col gap-6">
                    <FormField
                      autoFocus
                      isRequired
                      label="Username"
                      placeholder="Masukkan username"
                      autoComplete="username"
                      value={username}
                      onChange={setUsername}
                    />
                    
                    <FormField
                      isRequired
                      type="password"
                      label="Password"
                      placeholder="Masukkan password"
                      autoComplete="current-password"
                      value={password}
                      onChange={setPassword}
                    />
                  </div>
                ) : (
                  <div className="flex flex-col gap-6">

                    <FormField
                      autoFocus
                      isRequired
                      label="Kode 2FA"
                      placeholder="123456"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={twoFactorToken}
                      onChange={(val) => {
                        setTwoFactorToken(val);
                        if (val.length === 6) {
                          handleLogin(undefined, val);
                        }
                      }}
                      className="[&_input]:text-center [&_input]:tracking-[0.5em] [&_input]:font-mono"
                    />
                  </div>
                )}

              {error && (
                <div className="text-sm [&>.vl-alert]:bg-danger/5 [&>.vl-alert]:border-danger/25"><Alert tone="danger" title={error} /></div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={isLoading}
                className="mt-2"
              >
                {isLoading ? "Memproses..." : show2FA ? "Verifikasi" : "Masuk"}
              </Button>

              {!show2FA && (
                <div className="text-center mt-4">
                  <Link href="/register" className="text-sm text-muted hover:text-ink transition-colors">
                    Belum punya akun? <span className="font-semibold text-accent hover:underline">Daftar di sini</span>
                  </Link>
                </div>
              )}
            </form>
          </div>
        </Card>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <LoginContent />
    </Suspense>
  );
}
