"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { FiLock, FiUser, FiMail, FiEye, FiEyeOff, FiHome } from "react-icons/fi";
import { motion } from "framer-motion";
import { Button } from "@heroui/react";
import { FormField } from "@/components";
import Link from "next/link";

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#0a0a0a]" />}>
      <RegisterContent />
    </Suspense>
  );
}

function RegisterContent() {
  // A household owner can share /register?invite=CODE.
  const [inviteCode, setInviteCode] = useState(useSearchParams().get("invite") ?? "");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [isConfirmVisible, setIsConfirmVisible] = useState(false);
  const router = useRouter();

  const toggleVisibility = () => setIsVisible(!isVisible);
  const toggleConfirmVisibility = () => setIsConfirmVisible(!isConfirmVisible);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!email.includes("@")) {
      setError("Email tidak valid");
      return;
    }
    
    // Strict username validation (no spaces, alphanumeric)
    const usernameRegex = /^[a-zA-Z0-9]+$/;
    if (!usernameRegex.test(username)) {
      setError("Username hanya boleh huruf dan angka tanpa spasi");
      return;
    }

    if (password !== confirmPassword) {
      setError("Password tidak cocok");
      return;
    }
    if (password.length < 6) {
      setError("Password minimal 6 karakter");
      return;
    }

    setIsLoading(true);
    setError("");

    try {
      const res = await fetch("/api/users/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, name, email, inviteCode: inviteCode.trim() || undefined })
      });

      const data = await res.json();

      if (res.ok) {
        // Redirect to login page on success
        router.push(data.inviteError ? "/login?registered=true&inviteFailed=true" : "/login?registered=true");
      } else {
        setError(data.error || "Gagal mendaftar");
      }
    } catch {
      setError("Terjadi kesalahan jaringan");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0a0a] flex items-center justify-center p-4 py-12">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md"
      >
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-transparent bg-clip-text bg-linear-to-r from-red-500 to-red-700 mb-2">
            Pendaftaran Akun
          </h1>
          <p className="text-neutral-400">Buat akun untuk mengelola email Anda sendiri</p>
        </div>

        <div className="bg-neutral-900/60 border border-white/10 backdrop-blur-xl shadow-lg rounded-2xl">
          <div className="p-8">
            <form onSubmit={handleRegister} className="flex flex-col gap-6">
              
              <FormField
                autoFocus
                isRequired
                label="Nama Lengkap"
                placeholder="Masukkan nama lengkap Anda"
                autoComplete="name"
                icon={<FiUser className="shrink-0" />}
                value={name}
                onChange={setName}
              />

              <FormField
                isRequired
                type="email"
                label="Email"
                placeholder="Masukkan alamat email Anda"
                autoComplete="email"
                icon={<FiMail className="shrink-0" />}
                value={email}
                onChange={setEmail}
              />

              <FormField
                isRequired
                label="Username Baru"
                placeholder="Buat username tanpa spasi"
                autoComplete="username"
                icon={<FiUser className="shrink-0" />}
                value={username}
                onChange={setUsername}
              />
              
              <FormField
                isRequired
                type={isVisible ? "text" : "password"}
                label="Password Baru"
                placeholder="Buat password (min. 6 karakter)"
                autoComplete="new-password"
                icon={<FiLock className="shrink-0" />}
                suffix={<VisibilityToggle visible={isVisible} onToggle={toggleVisibility} />}
                value={password}
                onChange={setPassword}
              />

              <FormField
                isRequired
                type={isConfirmVisible ? "text" : "password"}
                label="Konfirmasi Password"
                placeholder="Ulangi password Anda"
                autoComplete="new-password"
                icon={<FiLock className="shrink-0" />}
                suffix={<VisibilityToggle visible={isConfirmVisible} onToggle={toggleConfirmVisibility} />}
                value={confirmPassword}
                onChange={setConfirmPassword}
              />

              <FormField
                label="Kode Undangan Rumah Tangga (opsional)"
                placeholder="Dari pemilik akun Netflix"
                autoComplete="off"
                icon={<FiHome className="shrink-0" />}
                value={inviteCode}
                onChange={setInviteCode}
                inputClassName="font-mono uppercase"
              />

              {error && (
                <p className="text-red-500 text-sm text-center font-medium">{error}</p>
              )}

              <Button 
                type="submit" 
                variant="danger"
                isPending={isLoading}
                className="w-full font-semibold shadow-lg shadow-red-500/20 mt-2 h-12 rounded-xl"
              >
                {isLoading ? "Memproses..." : "Daftar Akun"}
              </Button>

              <div className="text-center mt-4">
                <Link href="/login" className="text-sm text-neutral-400 hover:text-white transition-colors">
                  Sudah punya akun? <span className="text-red-500 hover:underline">Masuk di sini</span>
                </Link>
              </div>
            </form>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

function VisibilityToggle({ visible, onToggle }: { visible: boolean; onToggle: () => void }) {
  return (
    <button className="focus:outline-hidden" type="button" onClick={onToggle} aria-label="toggle password visibility">
      {visible ? (
        <FiEyeOff className="text-xl text-neutral-400 pointer-events-none" />
      ) : (
        <FiEye className="text-xl text-neutral-400 pointer-events-none" />
      )}
    </button>
  );
}
