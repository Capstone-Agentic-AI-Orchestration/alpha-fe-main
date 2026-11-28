import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiService } from '@/shared/services/apiService';
import { InquiryEmailEditor } from './InquiryEmailEditor';
import { InviteClientOption } from './InviteClientOption';
import { pmTicketApi } from './pmApi';
import { EMAIL_PATTERN } from './publicIntakeContract';
import { PublicInquiryForm } from './PublicInquiryForm';

afterEach(() => vi.restoreAllMocks());

describe('fixing a mistyped inquiry email', () => {
  it('sends the corrected address and returns whether an old invitation was stopped', async () => {
    const request = vi.spyOn(apiService, 'ticketRequest').mockResolvedValue({
      intakeId: 'intake/1', email: 'james.reyes@gmail.com', invitationCancelled: true,
    } as never);
    await expect(pmTicketApi.correctCentralIntakeEmail('intake/1', 'james.reyes@gmail.com'))
      .resolves.toEqual({ intakeId: 'intake/1', email: 'james.reyes@gmail.com', invitationCancelled: true });
    expect(request).toHaveBeenCalledWith('/tickets/intakes/intake%2F1/email', {
      method: 'POST', body: JSON.stringify({ schemaVersion: 1, email: 'james.reyes@gmail.com' }),
    });
  });

  it('rejects a response for a different inquiry', async () => {
    vi.spyOn(apiService, 'ticketRequest').mockResolvedValue({ intakeId: 'other', email: 'a@b.co', invitationCancelled: false } as never);
    await expect(pmTicketApi.correctCentralIntakeEmail('intake-1', 'a@b.co')).rejects.toThrow('Email change response is invalid.');
  });

  it('tells the PM that saving stops an invitation already sent to an accepted inquiry', () => {
    const html = renderToStaticMarkup(<InquiryEmailEditor email="james.reyes@gmial.com" accepted onSave={async () => undefined} onCancel={() => undefined} />);
    expect(html).toContain('value="james.reyes@gmial.com"');
    expect(html).toContain('Any invitation already sent to the old address stops working');
    expect(html).toContain('Save email');
  });

  it('warns that the address is unverified next to the invite choice', () => {
    const html = renderToStaticMarkup(<InviteClientOption email="james.reyes@gmail.com" checked={false} onChange={() => undefined} />);
    expect(html).not.toContain('checked=""');
    expect(html).toContain('This address is not verified');
  });
});

describe('the public form email check', () => {
  it('requires a domain with a dot, like the server', () => {
    const pattern = new RegExp(`^(?:${EMAIL_PATTERN})$`);
    expect(pattern.test('james.reyes@gmail.com')).toBe(true);
    expect(pattern.test('maria@acme')).toBe(false);
    expect(pattern.test('no-at-sign.com')).toBe(false);
    const html = renderToStaticMarkup(<PublicInquiryForm onSubmit={async () => ({ received: true })} onCancel={() => undefined} />);
    expect(html).toContain(`pattern="${EMAIL_PATTERN}"`);
  });
});
