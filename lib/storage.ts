import { storage } from 'wxt/utils/storage';
import type { PixelEvent } from './pixels';

// session: per-tab state, survives service-worker restarts, gone when the browser closes.
// local:   persistent user data.

export type TabInfo = { odoo?: boolean; wp?: boolean; json?: boolean };
export type Refresh = { seconds: number; hard: boolean };
export type StashTab = { id?: string; url: string; title: string }; // id = bookmark id
export type StashGroup = { id: string; created: number; tabs: StashTab[] }; // id = bookmark folder id
export type Settings = {
  adblock: boolean;
  paused: string[]; // hostnames where blocking is off
  genericCosmetic: boolean; // uBOL "complete" mode: generic element hiding on every site
};

export const tabInfo = (tabId: number) => storage.defineItem<TabInfo>(`session:tab.${tabId}`, { fallback: {} });
export const pixelsOf = (tabId: number) => storage.defineItem<PixelEvent[]>(`session:pixels.${tabId}`, { fallback: [] });
export const refreshOf = (tabId: number) => storage.defineItem<Refresh | null>(`session:refresh.${tabId}`, { fallback: null });

/**
 * Deep plain copy. Svelte $state values are Proxies, and chrome.storage stores a proxied
 * array as an object ({"0":…}), so everything written from UI pages goes through this.
 */
export const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v));
/** Turns an array that was stored as {"0":…,"1":…} back into an array. */
export const asArray = <T>(v: T[] | Record<string, T> | null | undefined): T[] => (Array.isArray(v) ? v : v ? Object.values(v) : []);

export const repairStash = (groups: StashGroup[] | Record<string, StashGroup> | null): StashGroup[] =>
  asArray(groups).map((g) => ({ ...g, tabs: asArray(g.tabs) })).filter((g) => g.tabs.length);
export const repairSettings = (s: Partial<Settings> | null): Settings => ({
  adblock: s?.adblock ?? true,
  genericCosmetic: s?.genericCosmetic ?? true,
  paused: asArray(s?.paused as string[] | undefined),
});

// Synced across devices on the same Chrome account (needs the fixed extension ID from wxt.config key).
// version 2 = one-time repair of data saved as objects by builds before 2026-11-27
/** Always read settings through this: it repairs malformed values (old builds, other devices). */
export const getSettings = async () => repairSettings(await settings.getValue());
export const settings = storage.defineItem<Settings>('sync:aio.settings', {
  fallback: { adblock: true, paused: [], genericCosmetic: true },
  version: 2,
  migrations: { 2: repairSettings },
});

export async function forgetTab(tabId: number) {
  await Promise.all([tabInfo(tabId).removeValue(), refreshOf(tabId).removeValue(), pixelsOf(tabId).removeValue()]);
}
