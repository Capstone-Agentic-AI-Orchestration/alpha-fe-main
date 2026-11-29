import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectAppEntry } from './entry';
import { InquiryEmailCodeStep } from './InquiryEmailCodeStep';
import { inquiryConfirmLink } from './InquiryConfirmPage';
import { emailConfirmed, inquiryStatus } from './inquiryPresentation';
import { InviteClientOption } from './InviteClientOption';
import { publicTicketIntakeApi } from './publicIntakeApi';

const reference = `INQ-${'A'.repeat(32)}`;
const token = 't'.repeat(43);

function json(status: number, payload: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('inquiry email code: browser API', () => {
  it('keeps the confirmation receipt from a submission', async () => {
    vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'alpha.example' } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(202, { received: true, publicReference: reference,
      confirmation: { token, email: 'james@example.test', emailSent: true } })));
    await expect(publicTicketIntakeApi.submitCentral({ inquiry: {} as never })).resolves.toEqual({ received: true, publicReference: reference,
      confirmation: { token, email: 'james@example.test', emailSent: true } });
  });

  it('confirms, resends and changes the email on their own routes, with the server reason on failure', async () => {
    vi.stubGlobal('window', { location: { protocol: 'https:', hostname: 'alpha.example' } });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json(200, { confirmed: true, publicReference: reference }))
      .mockResolvedValueOnce(json(200, { email: 'james@example.test', emailSent: true }))
      .mockResolvedValueOnce(json(200, { email: 'fixed@example.test', emailSent: true }))
      .mockResolvedValueOnce(json(400, { code: 'ticket_intake_code_invalid' }))
      .mockResolvedValueOnce(json(429, { code: 'ticket_intake_resend_wait' }, { 'Retry-After': '12' }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(publicTicketIntakeApi.confirmCode({ token, code: '123456' })).resolves.toEqual({ publicReference: reference });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/public/ticket-intakes/confirmation/code');
    expect(JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body))).toEqual({ schemaVersion: 1, token, code: '123456' });
    await expect(publicTicketIntakeApi.resendCode(token)).resolves.toEqual({ email: 'james@example.test', emailSent: true });
    await expect(publicTicketIntakeApi.changeEmail(token, 'fixed@example.test')).resolves.toEqual({ email: 'fixed@example.test', emailSent: true });
    expect(fetchMock.mock.calls[2][0]).toBe('/api/public/ticket-intakes/confirmation/email');
    await expect(publicTicketIntakeApi.confirmCode({ inquiry: 'i-1', code: '000000' })).rejects.toThrow('That code is not right');
    await expect(publicTicketIntakeApi.resendCode(token)).rejects.toMatchObject({ retryAfterSeconds: 12, code: 'ticket_intake_resend_wait' });
  });
});

describe('inquiry email code: screens', () => {
  it('asks for the code and offers a new code or a different address', () => {
    const html = renderToStaticMarkup(<InquiryEmailCodeStep confirmation={{ token, email: 'james.reyes@gmial.com', emailSent: true }} publicReference={reference} />);
    expect(html).toContain('Check your email');
    expect(html).toContain('james.reyes@gmial.com');
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain('Send a new code');
    expect(html).toContain('Wrong email? Change it');
    expect(html).toContain('INQ-AAAAAAAA');
  });

  it('says so when the code email could not be sent', () => {
    const html = renderToStaticMarkup(<InquiryEmailCodeStep confirmation={{ token, email: 'a@example.test', emailSent: false }} publicReference={null} />);
    expect(html).toContain('We could not send the code');
  });

  it('opens the confirm page only from a complete email link', () => {
    expect(selectAppEntry({ pathname: '/', search: '', hostname: 'alpha.example', protocol: 'https:', hash: '#/inquiry/confirm?inquiry=i-1&code=123456' }, false))
      .toBe('inquiry-confirm');
    expect(inquiryConfirmLink('#/inquiry/confirm?inquiry=i-1&code=123456')).toEqual({ inquiry: 'i-1', code: '123456' });
    expect(inquiryConfirmLink('#/inquiry/confirm?inquiry=i-1&code=12')).toBeNull();
    expect(inquiryConfirmLink('#/inquiry/confirm?code=123456')).toBeNull();
  });

  it('tells the PM which website inquiries have a confirmed email', () => {
    expect(emailConfirmed({ kind: 'public_inquiry', emailConfirmedAt: '2026-11-29T00:00:00.000Z' })).toBe(true);
    expect(emailConfirmed({ kind: 'public_inquiry', emailConfirmedAt: null })).toBe(false);
    expect(inquiryStatus({ kind: 'public_inquiry', status: 'pending', emailConfirmedAt: '2026-11-29T00:00:00.000Z' }, 'pending')).toBe('New · email confirmed');
    expect(inquiryStatus({ kind: 'public_inquiry', status: 'pending', emailConfirmedAt: null }, 'pending')).toBe('New · email not verified');
    expect(renderToStaticMarkup(<InviteClientOption email="a@example.test" confirmed checked onChange={() => undefined} />))
      .toContain('The sender confirmed this address');
  });
});
