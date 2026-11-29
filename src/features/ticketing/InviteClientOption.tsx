/**
 * The "invite this person to the client portal" choice offered when a PM starts work from a public inquiry.
 * Callers tick it by default only when the sender confirmed the address with the emailed code.
 */
export function InviteClientOption({ email, confirmed = false, checked, onChange, disabled = false }: {
  email: string; confirmed?: boolean; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
  return <label className="flex items-start gap-3 text-sm text-content">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} className="mt-1 accent-brand-500" />
    <span className="min-w-0">Email <span className="break-all font-medium">{email}</span> an invitation to the client portal
      <span className="mt-1 block text-xs text-content-muted">They see this project once they set a password. Until then they have no access.</span>
      {confirmed
        ? <span className="mt-1 block text-xs text-status-success">The sender confirmed this address with the code we emailed.</span>
        : <span className="mt-1 block text-xs text-status-warning">This address is not verified. Make sure it is right first; if it isn’t, change it on the inquiry. You can also invite later from Inquiries → Handled.</span>}
    </span>
  </label>;
}
