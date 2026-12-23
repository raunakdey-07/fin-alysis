/**
 * The link-preview card. A shared link previewed as text only, because the
 * site had no Open Graph or Twitter image.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PREVIEW_ALT, PREVIEW_SIZE, renderPreviewCard } from '@/components/og/preview-card';

describe('the link-preview card', () => {
  it('renders a 1200 x 630 PNG', async () => {
    const response = renderPreviewCard();
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(response.headers.get('content-type')).toBe('image/png');
    // PNG signature, then the IHDR width and height.
    expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const view = new DataView(bytes.buffer);
    expect(view.getUint32(16)).toBe(PREVIEW_SIZE.width);
    expect(view.getUint32(20)).toBe(PREVIEW_SIZE.height);
    expect(bytes.length).toBeGreaterThan(10_000);
  });

  it('describes the image for readers who cannot see it', () => {
    expect(PREVIEW_ALT).toMatch(/^Fin-alysis: /);
  });

  it('is used for both Open Graph and Twitter, as a large card', () => {
    for (const file of ['app/opengraph-image.tsx', 'app/twitter-image.tsx']) {
      expect(readFileSync(file, 'utf8')).toContain('renderPreviewCard()');
    }
    expect(readFileSync('app/layout.tsx', 'utf8')).toContain('card: "summary_large_image"');
  });
});

describe('the Google Search Console tag', () => {
  it('names the owner of the site', () => {
    expect(readFileSync('app/layout.tsx', 'utf8')).toContain(
      'verification: { google: "LJ-tpQGY-3I2OzFJNjLlKrk1Z7D3GqpGALhf3PMjdlI" }'
    );
  });
});
