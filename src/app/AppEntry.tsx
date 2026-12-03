import { EntrySkeleton } from '@/shared/components/ui/skeleton';
import { AlphaStartupLoader } from '@/features/onboarding/AlphaStartupLoader';
import { lazy, Suspense, useEffect } from 'react';
import type { AppEntry as Entry } from '@/features/ticketing/entry';
import ClientActivationUnavailable from '@/features/ticketing/ClientActivationUnavailable';
import PublicInquiryUnavailable from '@/features/ticketing/PublicInquiryUnavailable';
import alphaMarkUrl from '@/assets/alpha-mark.png';

const InternalApp = lazy(() => import('./InternalApp'));
const ClientPortal = lazy(() => import('@/features/ticketing/ClientPortal'));
const ClientLandingPage = lazy(() => import('@/features/landing/ClientLandingPage'));
const ClientPasswordRecovery = lazy(() => import('@/features/ticketing/ClientPasswordRecovery'));
const InquiryConfirmPage = lazy(() => import('@/features/ticketing/InquiryConfirmPage'));
const TicketingPreview = import.meta.env.DEV ? lazy(() => import('@/features/ticketing/TicketingPreview')) : null;
const OperationsPreview = import.meta.env.DEV ? lazy(() => import('@/features/operations/OperationsPreview')) : null;

/** Tells the index.html loading screen (public pages only) that the page is on screen. */
function LoaderDone() {
  useEffect(() => {
    (globalThis as { axLoader?: { done: () => void } }).axLoader?.done();
  }, []);
  return null;
}

export default function AppEntry({ entry }: { entry: Entry }) {
  if (entry === 'client-activation') return <><ClientActivationUnavailable /><LoaderDone /></>;
  if (entry === 'public-inquiry-unavailable') return <><PublicInquiryUnavailable /><LoaderDone /></>;
  if (entry === 'inquiry-confirm') return <><Suspense fallback={<EntrySkeleton label="Loading page" />}><InquiryConfirmPage /></Suspense><LoaderDone /></>;
  if (entry === 'preview-operations') return OperationsPreview
    ? <><Suspense fallback={<EntrySkeleton label="Loading preview" />}><OperationsPreview /></Suspense><LoaderDone /></>
    : <EntrySkeleton label="Preview is available in development only" />;
  if ((entry === 'preview-client' || entry === 'preview-pm') && !TicketingPreview) return (
    <main className="min-h-dvh flex items-center justify-center bg-canvas p-6">
      <section className="w-full max-w-md rounded-2xl border border-divider bg-surface p-7 space-y-4">
        <img src={alphaMarkUrl} alt="Alpha" className="h-10 w-10 object-contain" />
        <h1 className="text-xl font-semibold text-content">Client access is not available yet</h1>
        <p className="text-sm text-content-secondary">Ticketing is being prepared. The project manager will send an invitation when secure client access is ready.</p>
        <p className="text-xs text-content-muted">No GitHub account or desktop download will be needed. No client sign-in or submission is enabled on this page.</p>
      </section>
    </main>
  );
  // Public pages sit under the Alphaexplora loading screen until LoaderDone mounts.
  const fallback = entry === 'internal'
    ? <AlphaStartupLoader label="Loading Alpha" />
    : <EntrySkeleton label="Loading page" />;
  return <Suspense fallback={fallback}>
    {entry === 'internal' ? <InternalApp /> : entry === 'landing' ? <ClientLandingPage />
      : entry === 'client-recovery' ? <ClientPasswordRecovery />
        : entry === 'client-portal' ? <ClientPortal communicationEnabled newRequestsDisabled={false} />
          : TicketingPreview && <TicketingPreview initialRole={entry === 'preview-pm' ? 'pm' : 'client'} />}
    <LoaderDone />
  </Suspense>;
}
