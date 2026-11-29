import { useState, type FormEvent } from 'react';
import { Mail, Send } from 'lucide-react';
import { EMAIL_PATTERN, type PublicInquiryCodeReceipt, type PublicInquiryConfirmation } from './publicIntakeContract';
import { publicTicketIntakeApi, PublicTicketIntakeApiError } from './publicIntakeApi';
import { shortReference } from './inquiryPresentation';

type CodeApi = Pick<typeof publicTicketIntakeApi, 'confirmCode' | 'resendCode' | 'changeEmail'>;

function failure(error: unknown, fallback: string): string {
  return error instanceof PublicTicketIntakeApiError ? error.message : fallback;
}

/**
 * After a website inquiry is submitted: the sender types the 6-digit code we
 * emailed. Nothing reaches the project manager until they do, so a mistyped
 * address shows up here, where the sender can still fix it.
 */
export function InquiryEmailCodeStep({ confirmation, publicReference, api = publicTicketIntakeApi, onConfirmed }: {
  confirmation: PublicInquiryConfirmation;
  publicReference: string | null;
  api?: CodeApi;
  onConfirmed?: () => void;
}) {
  const [email, setEmail] = useState(confirmation.email);
  const [emailSent, setEmailSent] = useState(confirmation.emailSent);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'confirm' | 'resend' | 'change' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [confirmedReference, setConfirmedReference] = useState<string | null>(null);

  const sent = (receipt: PublicInquiryCodeReceipt, changed: boolean) => {
    setEmail(receipt.email); setEmailSent(receipt.emailSent); setCode('');
    setNotice(receipt.emailSent ? `${changed ? 'Address updated. ' : ''}A new code is on its way to ${receipt.email}.` : '');
    if (!receipt.emailSent) setError('We could not send the code. Check the address, then send a new code.');
  };
  const confirm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !/^\d{6}$/.test(code)) return;
    setBusy('confirm'); setError(''); setNotice('');
    try {
      const result = await api.confirmCode({ token: confirmation.token, code });
      setConfirmedReference(result.publicReference);
      onConfirmed?.();
    } catch (confirmError) { setError(failure(confirmError, 'We could not check the code. Please try again.')); }
    finally { setBusy(null); }
  };
  const resend = async () => {
    if (busy) return;
    setBusy('resend'); setError(''); setNotice('');
    try { sent(await api.resendCode(confirmation.token), false); }
    catch (resendError) { setError(failure(resendError, 'We could not send a new code. Please try again.')); }
    finally { setBusy(null); }
  };
  const change = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = newEmail.trim().toLowerCase();
    if (busy || !next) return;
    setBusy('change'); setError(''); setNotice('');
    try { sent(await api.changeEmail(confirmation.token, next), true); setChanging(false); setNewEmail(''); }
    catch (changeError) { setError(failure(changeError, 'We could not change the address. Please try again.')); }
    finally { setBusy(null); }
  };

  if (confirmedReference) {
    return <section className="ca-form iq-form" aria-label="Inquiry sent">
      <p role="status" className="ca-error is-success iq-wide"><span>Email confirmed. Your inquiry is with the project manager
        · reference <span className="whitespace-nowrap font-mono" title={confirmedReference}>{shortReference(confirmedReference)}</span>.
        They will reply to <strong className="break-all">{email}</strong>.</span></p>
    </section>;
  }

  return <section className="ca-form iq-form" aria-label="Confirm your email">
    <div className="iq-wide">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Mail size={18} aria-hidden="true" />Check your email</h2>
      <p className="mt-2 text-sm">We sent a 6-digit code to <strong className="break-all">{email}</strong>. Enter it to send your inquiry
        {publicReference ? <> (<span className="whitespace-nowrap font-mono" title={publicReference}>{shortReference(publicReference)}</span>)</> : null} to the project manager.</p>
      <p className="mt-1 mb-4 text-xs opacity-75">The code works for 15 minutes. Nothing reaches the project manager until it is entered. Not there? Check spam, or the address above.</p>
    </div>
    {!changing && <form className="iq-wide flex flex-wrap items-end gap-3" aria-label="Confirmation code" onSubmit={event => void confirm(event)}>
      <label className="ca-field"><span>Code</span>
        <input required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} placeholder="123456"
          disabled={busy !== null} value={code} onChange={event => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
          className="font-mono tracking-[0.3em]" /></label>
      <button className="ca-submit min-h-[44px]" type="submit" disabled={busy !== null || code.length !== 6}>
        <span className="ca-submit-text">{busy === 'confirm' ? 'Checking…' : 'Confirm and send'}</span><span className="ca-submit-icon"><Send size={15} /></span></button>
    </form>}
    {changing && <form className="iq-wide flex flex-wrap items-end gap-3" aria-label="Change email" onSubmit={event => void change(event)}>
      <label className="ca-field"><span>Correct email</span>
        <input type="email" required maxLength={254} pattern={EMAIL_PATTERN} autoComplete="email" disabled={busy !== null}
          value={newEmail} onChange={event => { setNewEmail(event.target.value); setError(''); }} title="Use the full address, like name@example.com" /></label>
      <button className="ca-submit min-h-[44px]" type="submit" disabled={busy !== null || !newEmail.trim()}>
        <span className="ca-submit-text">{busy === 'change' ? 'Sending…' : 'Send code here'}</span><span className="ca-submit-icon"><Send size={15} /></span></button>
      <button type="button" className="ca-link min-h-[44px]" disabled={busy !== null} onClick={() => { setChanging(false); setError(''); }}>Cancel</button>
    </form>}
    {error && <p role="alert" className="ca-error iq-wide">{error}</p>}
    {!error && !emailSent && <p role="alert" className="ca-error is-warning iq-wide">We could not send the code. Check the address, then send a new code.</p>}
    {notice && <p role="status" className="ca-error is-success iq-wide">{notice}</p>}
    {!changing && <p className="iq-wide flex flex-wrap gap-4 text-sm">
      <button type="button" className="ca-link" disabled={busy !== null} onClick={() => void resend()}>{busy === 'resend' ? 'Sending…' : 'Send a new code'}</button>
      <button type="button" className="ca-link" disabled={busy !== null} onClick={() => { setChanging(true); setNewEmail(email); setError(''); setNotice(''); }}>Wrong email? Change it</button>
    </p>}
  </section>;
}
