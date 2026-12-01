"use client";

import { SessionProvider } from 'next-auth/react';

// HeroUI 3 needs no provider; its theme comes from CSS (see globals.css).
export function Providers({ children }: { children: React.ReactNode }) {
  return <SessionProvider>{children}</SessionProvider>;
}
