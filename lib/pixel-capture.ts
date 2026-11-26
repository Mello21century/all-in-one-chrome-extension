import { browser } from 'wxt/browser';
import { parsePixelRequest, PIXEL_URLS, type PixelEvent } from './pixels';
import { pixelsOf } from './storage';

const MAX_EVENTS = 300;
// Serialise read-modify-write per tab so concurrent pixel requests don't overwrite each other.
const queues = new Map<number, Promise<unknown>>();
function update(tabId: number, fn: (events: PixelEvent[]) => PixelEvent[] | null) {
  const next = (queues.get(tabId) ?? Promise.resolve()).then(async () => {
    const item = pixelsOf(tabId);
    const out = fn(await item.getValue());
    if (out) await item.setValue(out.slice(-MAX_EVENTS));
  });
  queues.set(tabId, next.catch(() => {}));
  return next;
}

function decodeBody(body: { formData?: Record<string, unknown[]>; raw?: chrome.webRequest.UploadData[] } | null | undefined) {
  if (!body) return undefined;
  if (body.formData) return body.formData as Record<string, string[]>;
  const bytes = body.raw?.map((r) => r.bytes).filter(Boolean) as ArrayBuffer[] | undefined;
  if (!bytes?.length) return undefined;
  const dec = new TextDecoder();
  return bytes.map((b) => dec.decode(b, { stream: true })).join('') + dec.decode();
}

export const clearPixels = (tabId: number) => update(tabId, () => []);

/** Registers listeners filtered to pixel endpoints only, so ordinary requests never wake the worker. */
export function capturePixels() {
  const filter = { urls: PIXEL_URLS };
  browser.webRequest.onBeforeRequest.addListener(
    (d) => {
      if (d.tabId < 0) return;
      const events = parsePixelRequest(d.url, decodeBody(d.requestBody), Math.round(d.timeStamp)).map((e) => ({ ...e, requestId: d.requestId }));
      if (events.length) update(d.tabId, (list) => [...list, ...events]);
    },
    filter,
    ['requestBody'],
  );
  const mark = (tabId: number, requestId: string, status: PixelEvent['status'], error?: string) =>
    tabId >= 0 &&
    update(tabId, (list) => {
      if (!list.some((e) => e.requestId === requestId)) return null;
      return list.map((e) => (e.requestId === requestId ? { ...e, status, error } : e));
    });
  browser.webRequest.onCompleted.addListener((d) => {
    mark(d.tabId, d.requestId, d.statusCode < 400 ? 'sent' : 'failed', d.statusCode >= 400 ? `HTTP ${d.statusCode}` : undefined);
  }, filter);
  browser.webRequest.onErrorOccurred.addListener((d) => {
    mark(d.tabId, d.requestId, d.error === 'net::ERR_BLOCKED_BY_CLIENT' ? 'blocked' : 'failed', d.error);
  }, filter);
}

export type BaseCode = { meta: string[] | null; tiktok: string[] | null; snap: boolean };

/** Which pixel base codes the page loaded (works even when no request got through). */
export async function readBaseCode(tabId: number): Promise<BaseCode> {
  const [r] = await browser.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: () => {
      const w = window as any;
      const keys = (o: unknown) => (o && typeof o === 'object' ? Object.keys(o) : []);
      return {
        meta: typeof w.fbq === 'function' ? keys(w.fbq.instance?.pixelsByID) : null,
        tiktok: w.ttq ? keys(w.ttq._i) : null,
        snap: typeof w.snaptr === 'function',
      };
    },
  });
  return r.result as BaseCode;
}
