import { browser } from 'wxt/browser';
import { refreshOf } from './storage';

const PREFIX = 'refresh:';
export const MIN_SECONDS = 30; // chrome.alarms floor. ponytail: page-side timer if shorter intervals are ever needed

export async function setRefresh(tabId: number, seconds: number, hard: boolean) {
  const s = Math.max(MIN_SECONDS, seconds);
  await browser.alarms.create(PREFIX + tabId, { periodInMinutes: s / 60, delayInMinutes: s / 60 });
  await refreshOf(tabId).setValue({ seconds: s, hard });
}

export async function clearRefresh(tabId: number) {
  await browser.alarms.clear(PREFIX + tabId);
  await refreshOf(tabId).removeValue();
}

export async function onRefreshAlarm(name: string) {
  if (!name.startsWith(PREFIX)) return;
  const tabId = Number(name.slice(PREFIX.length));
  const cfg = await refreshOf(tabId).getValue();
  if (!cfg) return browser.alarms.clear(name);
  await browser.tabs.reload(tabId, { bypassCache: cfg.hard }).catch(() => clearRefresh(tabId));
}
