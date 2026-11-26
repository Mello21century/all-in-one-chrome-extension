import { browser } from 'wxt/browser';

export type DebugMode = '' | '1' | 'assets';
const CYCLE: DebugMode[] = ['', '1', 'assets'];

export function modeFromUrl(url: string): DebugMode {
  const v = new URL(url).searchParams.get('debug');
  if (v == null || v === '' || v === '0') return '';
  return v.includes('assets') ? 'assets' : '1';
}

// Legacy Odoo (<13) treats any `debug` param as on, so "off" is an empty value; newer versions need `0`.
export function debugUrl(url: string, mode: DebugMode, legacy: boolean): string {
  const u = new URL(url);
  u.searchParams.set('debug', mode || (legacy ? '' : '0'));
  return u.toString();
}

export const nextMode = (m: DebugMode): DebugMode => CYCLE[(CYCLE.indexOf(m) + 1) % CYCLE.length];

/** Reads window.odoo in the page. null = not an Odoo page. */
export async function readOdoo(tabId: number): Promise<{ legacy: boolean } | null> {
  const [r] = await browser.scripting.executeScript({
    target: { tabId },
    world: 'MAIN',
    func: () => {
      const o = (window as any).odoo;
      return o && 'debug' in o ? { legacy: typeof o.debug === 'boolean' } : null;
    },
  });
  return (r?.result as { legacy: boolean } | null) ?? null;
}

export async function setOdooDebug(tab: { id?: number; url?: string }, mode?: DebugMode) {
  if (!tab.id || !tab.url) return;
  const odoo = await readOdoo(tab.id).catch(() => null);
  if (!odoo) return;
  const target = mode ?? nextMode(modeFromUrl(tab.url));
  await browser.tabs.update(tab.id, { url: debugUrl(tab.url, target, odoo.legacy) });
}
