import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LocalPreviewTab, WebPreviewCard, previewAnchorId, previewCovered } from './LocalPreview';
import type { LocalPreview } from '@/shared/types/localPreview';
const record = { id: 'preview', repository: 'acme/site', branch: 'dev', commit: 'a'.repeat(40), source: 'saved-build', state: 'stopped', logs: '' } as LocalPreview;

describe('what hides the native preview', () => {
  const area = { left: 1300, top: 230, right: 1900, bottom: 1040 };
  const element = (box: { left: number; top: number; width: number; height: number }, hidden = false) => ({
    closest: () => (hidden ? {} : null),
    getClientRects: () => (hidden ? [] : [box]),
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height })
  });
  const doc = (...elements: ReturnType<typeof element>[]) => ({ querySelectorAll: () => elements }) as unknown as Document;

  it('hides it only for a menu or dialog drawn over it', () => {
    expect(previewCovered(doc(element({ left: 1400, top: 300, width: 300, height: 200 })), area)).toBe(true);
  });
  it('keeps it for a menu in the chat column or a section open in a hidden tab', () => {
    const chatMenu = element({ left: 1080, top: 860, width: 150, height: 70 });
    const hiddenTab = element({ left: 0, top: 0, width: 0, height: 0 }, true);
    expect(previewCovered(doc(chatMenu, hiddenTab), area)).toBe(false);
  });
});
describe('local preview display', () => {
  it('lists the backends started beside the website, with where they answer or why they did not', () => {
    const panel = renderToStaticMarkup(<LocalPreviewTab error="" record={{ ...record, state: 'starting', services: [
      { repository: 'acme/site-be', commit: 'b'.repeat(40), state: 'ready', origin: 'http://127.0.0.1:61001' },
      { repository: 'acme/payments', app: 'api', commit: 'c'.repeat(40), state: 'failed', error: 'payments/api did not answer within 60 seconds.' }
    ] }} />);
    expect(panel).toContain('Connected backends'); expect(panel).toContain('site-be'); expect(panel).toContain('connected');
    expect(panel).toContain('http://127.0.0.1:61001'); expect(panel).toContain('payments/api'); expect(panel).toContain('not running');
    expect(panel).toContain('did not answer within 60 seconds');
    expect(renderToStaticMarkup(<LocalPreviewTab record={record} error="" />)).not.toContain('Connected backends');
  });
  it('shows captured browser failures separately from server readiness', () => {
    const panel = renderToStaticMarkup(<LocalPreviewTab record={{ ...record, state: 'ready', browserDiagnostics: [{ kind: 'blocked', message: 'Preview isolation blocked resource: https://images.example/photo.jpg', timestamp: '2026-10-25T00:00:00Z' }] }} error="" />);
    expect(panel).toContain('Browser diagnostics'); expect(panel).toContain('images.example/photo.jpg');
    expect(panel).toContain('reflect preview isolation'); expect(panel).toContain('Local · ready');
  });
  it('shows the requested compact card and availability instead of inventing an embed', () => {
    const card = renderToStaticMarkup(<WebPreviewCard record={record} onOpen={() => {}} />);
    expect(card).toContain('Web preview'); expect(card).toContain('Open in'); expect(card).toContain('Right panel');
    const panel = renderToStaticMarkup(<LocalPreviewTab record={record} error="" />);
    expect(panel).toContain('Saved build checkpoint'); expect(panel).toContain('aaaaaaaa'); expect(panel).toContain('available in Alpha desktop');
    expect(panel).not.toContain('Start preview'); expect(panel).not.toContain('Preview codebase'); expect(panel).not.toContain('>Restart<');
    expect(panel).toContain('Ask the Orchestrator in the main chat');
    expect(panel).not.toContain('<iframe'); expect(panel).not.toContain('Session ·');
  });
});

/** The side panel only shows the website; opening it elsewhere stays on the chat's card. */
describe('the web preview tab in the side panel', () => {
  it('has no controls while the website runs', () => {
    const panel = renderToStaticMarkup(<LocalPreviewTab record={{ ...record, state: 'ready' }} error="" />);
    expect(panel).toContain('Local · ready');
    expect(panel).not.toContain('<button');
    expect(panel).not.toContain('>Stop<'); expect(panel).not.toContain('Browser<'); expect(panel).not.toContain('Reload');
  });
});

/** The preview card used to sit below the newest message for ever; it now stays with its reply. */
describe('where the preview card sits in the conversation', () => {
  const messages = [
    { id: 'ask', senderType: 'user', timestamp: '2026-11-20T10:00:00Z' },
    { id: 'reply', senderType: 'agent', timestamp: '2026-11-20T10:00:05Z' },
    { id: 'later-ask', senderType: 'user', timestamp: '2026-11-20T10:05:00Z' },
    { id: 'later-reply', senderType: 'agent', timestamp: '2026-11-20T10:05:05Z' }
  ];
  it('goes under the reply to the request that started it, not under later messages', () => {
    expect(previewAnchorId(messages, { messageId: 'ask', createdAt: '2026-11-20T10:00:02Z' })).toBe('reply');
    expect(previewAnchorId(messages, { messageId: 'reply', createdAt: '2026-11-20T10:00:02Z' })).toBe('reply');
  });
  it('falls back to the last reply before the preview started, or nothing', () => {
    expect(previewAnchorId(messages, { createdAt: '2026-11-20T10:01:00Z' })).toBe('reply');
    expect(previewAnchorId(messages, { messageId: 'gone', createdAt: '2026-11-20T09:00:00Z' })).toBeNull();
  });
});
