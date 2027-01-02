"use client";

import { SessionProvider } from 'next-auth/react';

// Velune UI needs no provider; its theme comes from CSS (see globals.css).
export function Providers({ children }: { children: React.ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}
