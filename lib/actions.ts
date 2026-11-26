import { browser } from 'wxt/browser';

export type FillMode = 'all' | 'form' | 'input';

/** Injects the fake filler (faker is bundled in it, so it loads only on demand). */
export async function fakeFill(tabId: number, mode: FillMode, frameId?: number) {
  const target = frameId != null ? { tabId, frameIds: [frameId] } : { tabId, allFrames: true };
  await browser.scripting.executeScript({ target, func: (m: FillMode) => ((self as any).__aioFillMode = m), args: [mode] });
  await browser.scripting.executeScript({ target, files: ['/fake-filler.js'] });
}

export const activeTab = async () => (await browser.tabs.query({ active: true, currentWindow: true }))[0];
