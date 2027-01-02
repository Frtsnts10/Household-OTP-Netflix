import { Card, Icon, Skeleton, Spinner } from "velune-ui";

// Full screen, only while the login session is being checked. It is part of the
// server-rendered page, so it shows before any JavaScript has loaded.
export function Splash() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-5 px-4 text-center">
      <span className="flex size-16 items-center justify-center rounded-2xl bg-accent-soft text-accent"><Icon name="shield" size={32} /></span>
      <p className="text-2xl font-extrabold tracking-tight">Household OTP</p>
      <span className="text-accent"><Spinner variant="dots" label="Memuat" /></span>
    </main>
  );
}

// Stands in for a settings card until its data arrives.
export function CardSkeleton() {
  return (
    <Card aria-busy="true" data-testid="card-skeleton" className="flex flex-col gap-4">
      <Skeleton width={180} height={24} />
      <Skeleton width="80%" height={14} />
      <Skeleton height={56} />
      <Skeleton height={56} />
    </Card>
  );
}
