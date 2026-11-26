import { describe, expect, it } from 'vitest';
import { groupPixels, parsePixelRequest, validate } from '../lib/pixels';

const META = '1234567890123456';
const TT = 'C1ABCDEFGHIJ23456789';
const SNAP = '0a1b2c3d-1111-2222-3333-444455556666';

describe('pixel parsing', () => {
  it('meta: query string and beacon body', () => {
    const [pv] = parsePixelRequest(`https://www.facebook.com/tr/?id=${META}&ev=PageView&dl=x`, undefined, 1);
    expect(pv).toMatchObject({ platform: 'meta', pixelId: META, event: 'PageView', params: {} });
    const [p] = parsePixelRequest('https://www.facebook.com/tr/', `id=${META}&ev=Purchase&cd%5Bvalue%5D=9.99&cd%5Bcurrency%5D=USD&eid=e1`);
    expect(p.params).toEqual({ value: '9.99', currency: 'USD', event_id: 'e1' });
    expect(parsePixelRequest('https://www.facebook.com/tr/?foo=1', undefined)).toEqual([]);
  });

  it('tiktok: single and batch JSON', () => {
    const one = JSON.stringify({ event: 'CompletePayment', context: { pixel: { code: TT } }, properties: { value: 20, currency: 'EUR', contents: [{ content_id: 'sku1' }] } });
    const [e] = parsePixelRequest('https://analytics.tiktok.com/api/v2/pixel', one);
    expect(e).toMatchObject({ platform: 'tiktok', pixelId: TT, event: 'CompletePayment' });
    expect(e.params).toMatchObject({ value: '20', currency: 'EUR', 'contents.0.content_id': 'sku1' });
    const batch = JSON.stringify({ batch: [{ event: 'Pageview', context: { pixel: { code: TT } } }, { event: 'ViewContent', context: { pixel: { code: TT } } }] });
    expect(parsePixelRequest('https://analytics.tiktok.com/api/v2/pixel/batch', batch).map((x) => x.event)).toEqual(['Pageview', 'ViewContent']);
    expect(parsePixelRequest('https://analytics.tiktok.com/api/v2/pixel', 'not json')).toEqual([]);
  });

  it('snap: form data, noise fields dropped', () => {
    const [e] = parsePixelRequest('https://tr.snapchat.com/p', { pid: [SNAP], ev: ['PURCHASE'], price: ['5'], currency: ['SAR'], ts: ['1'], u_hem: ['x'] });
    expect(e).toMatchObject({ platform: 'snap', pixelId: SNAP, event: 'PURCHASE', params: { price: '5', currency: 'SAR' } });
  });
});

describe('pixel validation', () => {
  const ev = (platform: any, pixelId: string, event: string, params: Record<string, string> = {}, time = 0, status: any = 'sent') =>
    ({ platform, pixelId, event, params, time, status });
  const texts = (issues: { text: string }[]) => issues.map((i) => i.text).join(' | ');

  it('clean setup has no errors or warnings', () => {
    const issues = validate('meta', META, [ev('meta', META, 'PageView'), ev('meta', META, 'Purchase', { value: '10', currency: 'USD' }, 5000)]);
    expect(issues.filter((i) => i.level !== 'info')).toEqual([]);
  });

  it('flags bad id, missing pageview, purchase fields, currency, duplicates, blocked', () => {
    const t = texts(
      validate('meta', '123', [
        ev('meta', '123', 'Purchase', { value: 'abc', currency: 'usd' }, 0, 'blocked'),
        ev('meta', '123', 'Purchase', { value: 'abc', currency: 'usd' }, 300),
        ev('meta', '123', 'MyThing', {}, 2000),
      ]),
    );
    expect(t).toContain('not 15–16 digits');
    expect(t).toContain('No PageView');
    expect(t).toContain('not a number');
    expect(t).toContain('not a 3-letter ISO code');
    expect(t).toContain('fired twice');
    expect(t).toContain('blocked');
    expect(t).toContain('MyThing: custom');
  });

  it('platform-specific rules', () => {
    expect(texts(validate('tiktok', TT, [ev('tiktok', TT, 'Pageview'), ev('tiktok', TT, 'CompletePayment')]))).toContain('CompletePayment: missing value');
    expect(texts(validate('snap', SNAP, [ev('snap', SNAP, 'PAGE_VIEW'), ev('snap', SNAP, 'PURCHASE', { price: '3', currency: 'SAR' })]))).not.toMatch(/missing/);
    expect(texts(validate('snap', 'nope', []))).toContain('not a UUID');
  });

  it('groups by platform + id', () => {
    const g = groupPixels([ev('meta', 'a', 'PageView'), ev('tiktok', 'a', 'Pageview'), ev('meta', 'a', 'Lead')]);
    expect(g.map((x) => [x.platform, x.events.length])).toEqual([['meta', 2], ['tiktok', 1]]);
  });
});
