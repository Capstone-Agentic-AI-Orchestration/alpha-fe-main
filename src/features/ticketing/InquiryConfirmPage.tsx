import { useEffect, useState } from 'react';
import { publicInquiryHref, publicTicketIntakeApi, PublicTicketIntakeApiError } from './publicIntakeApi';
import { shortReference } from './inquiryPresentation';
import { ClientPublicShell } from './publicClient/ClientPublicShell';
import './clientAuth.css';

/** The inquiry and code from `#/inquiry/confirm?inquiry=…&code=…`, or null when the link is incomplete. */
export function inquiryConfirmLink(hash: string): { inquiry: string; code: string } | null {
  const query = new URLSearchParams(hash.split('?').slice(1).join('?'));
  const inquiry = query.get('inquiry') ?? '';
  const code = query.get('code') ?? '';
  return inquiry && inquiry.length <= 200 && /^\d{6}$/.test(code) ? { inquiry, code } : null;
}

type ConfirmState = { kind: 'checking' } | { kind: 'confirmed'; reference: string } | { kind: 'failed'; message: string };

/**
 * Opened from the link in the code email. JavaScript does the confirming, so a
 * mail scanner that only fetches the page cannot confirm an inquiry by itself.
 */
export default function InquiryConfirmPage({ api = publicTicketIntakeApi }: { api?: Pick<typeof publicTicketIntakeApi, 'confirmCode'> }) {
  const [state, setState] = useState<ConfirmState>({ kind: 'checking' });
  useEffect(() => {
    const link = inquiryConfirmLink(typeof window === 'undefined' ? '' : window.location.hash);
    if (!link) { setState({ kind: 'failed', message: 'This link is incomplete. Enter the code from the email on the inquiry page instead.' }); return; }
    let active = true;
    void api.confirmCode(link).then(result => {
      if (active) setState({ kind: 'confirmed', reference: result.publicReference });
    }).catch(error => {
      if (active) setState({ kind: 'failed', message: error instanceof PublicTicketIntakeApiError ? error.message : 'We could not confirm your inquiry. Please try again.' });
    });
    return () => { active = false; };
  }, [api]);

  return <ClientPublicShell page="inquiry" slug="" navigationLocked={false} hasDraft={false}>
    <section className="public-container iq-section" aria-label="Confirm your inquiry">
      <div className="iq-layout">
        <div className="iq-copy"><div className="public-inquiry-intro"><h1>Confirm your email<span>.</span></h1></div></div>
        <div className="ca-form iq-form">
          {state.kind === 'checking' && <p role="status" className="ca-error iq-wide"><span>Confirming your inquiry…</span></p>}
          {state.kind === 'confirmed' && <p role="status" className="ca-error is-success iq-wide"><span>Email confirmed. Your inquiry
            {' '}(<span className="whitespace-nowrap font-mono" title={state.reference}>{shortReference(state.reference)}</span>) is with the project manager, who will reply by email.</span></p>}
          {state.kind === 'failed' && <>
            <p role="alert" className="ca-error iq-wide"><span>{state.message}</span></p>
            <p className="iq-wide text-sm"><a className="ca-link" href={publicInquiryHref('')}>Send a new inquiry</a></p>
          </>}
        </div>
      </div>
    </section>
  </ClientPublicShell>;
}
