import { useState, type FormEvent } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { ApiRequestError } from '@/shared/services/apiService';
import { EMAIL_PATTERN } from './publicIntakeContract';

/** Why a correction was refused, in the PM's words. The server's 400/409 messages are already written for people. */
function correctionError(error: unknown): string {
  if (error instanceof ApiRequestError) {
    if ((error.status === 400 || error.status === 409) && error.message) return error.message;
    if (error.status === 403) return 'You need PM access in this workspace to change the email.';
    if (error.status === 404) return 'This inquiry is no longer available. Refresh the inbox.';
  }
  return 'The email could not be changed. Check your connection and try again.';
}

/**
 * Fix a mistyped address on a website inquiry. Saving it on an accepted inquiry
 * also stops any invitation already sent to the old address.
 */
export function InquiryEmailEditor({ email, accepted, onSave, onCancel }: {
  email: string;
  /** The inquiry is already a request, so a pending invitation may be cancelled. */
  accepted: boolean;
  onSave: (email: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(email);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = value.trim().toLowerCase();
    if (saving || !next) return;
    if (next === email.toLowerCase()) { onCancel(); return; }
    setSaving(true); setError('');
    try { await onSave(next); }
    catch (saveError) { setError(correctionError(saveError)); }
    finally { setSaving(false); }
  };
  return <form className="pm-inquiries__clarification-form" aria-label="Change email" onSubmit={event => void submit(event)}>
    <div><h3>Change email</h3>
      <p>Use the address the client confirmed with you. {accepted
        ? 'Any invitation already sent to the old address stops working, and you can send a new one.'
        : 'Invitations and updates go to the new address.'} The original address stays in the inquiry’s history.</p></div>
    <label className="pm-inquiries__decline-note"><span>Email</span>
      <input type="email" required maxLength={254} pattern={EMAIL_PATTERN} autoComplete="off" spellCheck={false} disabled={saving}
        value={value} onChange={event => { setValue(event.target.value); setError(''); }}
        title="Use an address like name@example.com"
        className="w-full rounded-lg border border-control bg-surface px-3 py-2 text-sm text-content" /></label>
    {error && <p role="alert" className="text-xs text-status-danger">{error}</p>}
    <div className="pm-inquiries__decision-actions">
      <button type="button" onClick={onCancel} disabled={saving} className="pm-inquiries__clarification-action">Cancel</button>
      <button type="submit" disabled={saving || !value.trim()}
        className="inline-flex items-center gap-2 rounded-lg bg-action px-4 py-2.5 text-sm font-medium text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50">
        {saving ? <RefreshCw size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}{saving ? 'Saving…' : 'Save email'}
      </button>
    </div>
  </form>;
}
