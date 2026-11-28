/** Wire shape paired with backend src/ticketing/intake.ts. */
export const PUBLIC_TICKET_INQUIRY_SCHEMA_VERSION = 1 as const;

/**
 * An `<input pattern>` for the address shape the server accepts: something@domain.tld.
 * The browser's own `type="email"` check also lets `name@domain` through, which the server rejects.
 */
export const EMAIL_PATTERN = '[^\\s@]+@[^\\s@]+\\.[^\\s@]+';

export interface PublicTicketInquiryPayload {
  schemaVersion: typeof PUBLIC_TICKET_INQUIRY_SCHEMA_VERSION;
  /** UUID idempotency key. Reuse for an unchanged retry; rotate after edits. */
  operationId: string;
  fullName: string;
  email: string;
  company: string | null;
  title: string;
  description: string;
  requestedDeadline: string | null;
}

export interface PublicTicketInquiryRequest {
  inquiry: PublicTicketInquiryPayload;
}

/** Central intake gets only its non-ticket inquiry receipt; workspace intake
 * retains the legacy generic response. Neither response grants account access. */
export interface PublicTicketInquiryResponse {
  received: true;
  publicReference?: string;
}
