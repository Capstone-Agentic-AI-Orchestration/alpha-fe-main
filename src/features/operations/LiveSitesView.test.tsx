import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { LiveSitesView } from './LiveSitesView';
import { previewSnapshot } from './operationsPreviewFixtures';

describe('Live sites & releases', () => {
  it('leads with live sites and keeps UAT client previews apart, as an amber notice and their own tab', () => {
    const html = renderToStaticMarkup(<LiveSitesView snapshot={previewSnapshot()} showWorkspace tab="live" onTab={() => undefined} />);
    // The red alert counts live sites only; the preview that is down is an amber notice.
    expect(html).toContain('1 live site is down now');
    expect(html).toContain('A client preview is down');
    expect(html).toMatch(/Client previews \(UAT\) <span[^>]*>1<\/span>/);
    // The first tab lists live sites; the UAT preview appears only in its notice, never in the live table.
    expect(html).toContain('shop.northstar.example');
    expect(html.match(/portal-uat\.vercel\.app/g)).toHaveLength(1);
  });
});
