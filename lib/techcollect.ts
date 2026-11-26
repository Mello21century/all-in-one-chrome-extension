import { browser } from 'wxt/browser';
import { storage } from 'wxt/utils/storage';
import { analyze, normalizeDom, type Detection, type Signals, type Tech } from './tech';
import { collectWordPress, type WpInfo } from './wordpress';

export type TechResult = { url: string; detections: Detection[]; wp: WpInfo | null; at: number };
const resultFor = (tabId: number) => storage.defineItem<TechResult | null>(`session:tech.${tabId}`, { fallback: null });

let techs: Promise<Record<string, Tech>> | undefined;
const loadTechs = (): Promise<Record<string, Tech>> => (techs ??= fetch('/tech/technologies.json').then((r) => r.json()));
export const loadCategories = (): Promise<Record<string, { name: string; priority: number }>> =>
  fetch('/tech/categories.json').then((r) => r.json());

/** Detects technologies of the tab's page; cached per tab+URL for the session. */
export async function detectTech(tab: chrome.tabs.Tab, force = false): Promise<TechResult> {
  const item = resultFor(tab.id!);
  const cached = await item.getValue();
  if (!force && cached && cached.url === tab.url) return cached;

  const all = await loadTechs();
  const jsPaths: Record<string, string[]> = {};
  const domSelectors: Record<string, Record<string, string[]>> = {}; // tech -> selector -> property names
  for (const [name, t] of Object.entries(all)) {
    if (t.js) jsPaths[name] = Object.keys(t.js);
    if (t.dom) domSelectors[name] = Object.fromEntries(Object.entries(normalizeDom(t.dom)).map(([sel, c]) => [sel, Object.keys(c.properties ?? {})]));
  }

  const [[page], headers, cookies, wp] = await Promise.all([
    browser.scripting.executeScript({ target: { tabId: tab.id! }, world: 'MAIN', func: collectInPage, args: [jsPaths, domSelectors] }),
    fetchHeaders(tab.url!),
    browser.cookies.getAll({ url: tab.url! }).catch(() => []),
    collectWordPress(tab.id!).catch(() => null),
  ]);
  const signals: Signals = {
    ...(page.result as Omit<Signals, 'headers' | 'cookies'>),
    headers,
    cookies: group(cookies.map((c) => [c.name, c.value])),
  };
  const result: TechResult = { url: tab.url!, detections: analyze(signals, all), wp, at: Date.now() };
  await item.setValue(result);
  return result;
}

const group = (pairs: [string, string][]) => {
  const out: Record<string, string[]> = {};
  for (const [k, v] of pairs) (out[k.toLowerCase()] ??= []).push(v);
  return out;
};

async function fetchHeaders(url: string): Promise<Record<string, string[]>> {
  try {
    const r = await fetch(url, { method: 'HEAD', credentials: 'include', cache: 'force-cache' });
    return group([...r.headers.entries()]);
  } catch {
    return {};
  }
}

// Runs in the page (MAIN world). Must be self-contained.
function collectInPage(jsPaths: Record<string, string[]>, domSelectors: Record<string, Record<string, string[]>>) {
  const meta: Record<string, string[]> = {};
  for (const m of document.querySelectorAll('meta')) {
    const key = (m.getAttribute('name') || m.getAttribute('property') || '').toLowerCase();
    if (key) (meta[key] ??= []).push(m.getAttribute('content') || '');
  }
  const js: Record<string, Record<string, string>> = {};
  for (const [tech, paths] of Object.entries(jsPaths)) {
    for (const path of paths) {
      try {
        let v: any = window;
        for (const part of path.split('.')) {
          if (v == null || !(part in Object(v))) {
            v = undefined;
            break;
          }
          v = v[part];
        }
        if (v === undefined) continue;
        (js[tech] ??= {})[path] = ['string', 'number', 'boolean'].includes(typeof v) ? String(v) : '';
      } catch {}
    }
  }
  const dom: Record<string, Record<string, { text: string; attributes: Record<string, string>; properties: Record<string, string> }[]>> = {};
  for (const [tech, selectors] of Object.entries(domSelectors)) {
    for (const [sel, props] of Object.entries(selectors)) {
      let nodes: Element[] = [];
      try {
        nodes = [...document.querySelectorAll(sel)].slice(0, 5);
      } catch {}
      if (!nodes.length) continue;
      (dom[tech] ??= {})[sel] = nodes.map((n) => {
        const properties: Record<string, string> = {};
        for (const k of props) if (k in n) properties[k] = String((n as any)[k] ?? '');
        return {
          text: (n.textContent || '').slice(0, 1000),
          attributes: Object.fromEntries([...n.attributes].map((a) => [a.name, a.value])),
          properties,
        };
      });
    }
  }
  return {
    url: location.href,
    html: document.documentElement.outerHTML.slice(0, 200_000),
    scriptSrc: [...document.scripts].map((s) => s.src).filter(Boolean),
    meta,
    js,
    dom,
  };
}
