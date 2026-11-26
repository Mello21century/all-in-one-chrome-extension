import { browser } from 'wxt/browser';
import { getSettings, plain, settings, type Settings } from './storage';

// Network blocking = uBOL static DNR rulesets (no JS). Element hiding = uBOL's own cosmetic
// runtime (public/ubol/js/*), registered as content scripts the way uBOL's scripting-manager does.

type Manifest = { version: string; network: { id: string }[]; specific: string[]; generic: string[] };
const PAUSE_RULE_ID = 1;
const CS_IDS = ['aio-css-specific', 'aio-css-generic'];

const getJSON = <T>(path: string): Promise<T> => fetch(path).then((r) => r.json());
const hostMatches = (hosts: string[]) =>
  hosts.filter((h) => h && h !== '*' && !h.endsWith('.*') && !h.includes('/')).flatMap((h) => [`*://${h}/*`, `*://*.${h}/*`]);

// Runs one at a time: two overlapping runs would both register the same content-script IDs
// ("Duplicate script ID") and leave half-applied rules.
let chain: Promise<unknown> = Promise.resolve();
/** Idempotent; background only. Call on install, startup and after settings change. */
export function applyAdblock() {
  const run = chain.then(apply);
  chain = run.catch((e) => console.error('applyAdblock', e));
  return run;
}

/** From any extension page: save settings and wait until the background has applied them. */
export async function saveSettings(next: Settings) {
  await settings.setValue(plain(next));
  await browser.runtime.sendMessage({ type: 'apply-settings' });
}

async function apply() {
  const [cfg, m] = await Promise.all([getSettings(), getJSON<Manifest>('/ubol/rulesets.json')]);
  const ids = m.network.map((r) => r.id);

  await browser.declarativeNetRequest.updateEnabledRulesets(cfg.adblock ? { enableRulesetIds: ids } : { disableRulesetIds: ids });
  await browser.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [PAUSE_RULE_ID],
    addRules: cfg.paused.length
      ? [{
          id: PAUSE_RULE_ID,
          priority: 1_000_000,
          action: { type: 'allowAllRequests' as chrome.declarativeNetRequest.RuleActionType },
          condition: {
            requestDomains: cfg.paused,
            resourceTypes: ['main_frame', 'sub_frame'] as chrome.declarativeNetRequest.ResourceType[],
          },
        }]
      : [],
  });

  // uBOL's css-specific.js reads its data from storage.local and its cache from storage.session.
  await browser.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
  const { 'ubol.version': loaded } = await browser.storage.local.get('ubol.version');
  if (loaded !== m.version) {
    const data = await Promise.all(m.specific.map(async (id) => [`css.specific.${id}`, await getJSON(`/ubol/specific/${id}.json`)]));
    await browser.storage.local.set({ ...Object.fromEntries(data), 'ubol.version': m.version });
  }
  await browser.storage.local.set({ filteringModeDetails: { none: cfg.paused } });
  const session = await browser.storage.session.get(null);
  await browser.storage.session.remove(Object.keys(session).filter((k) => k.startsWith('cache.css.')));

  const registered = await browser.scripting.getRegisteredContentScripts({ ids: CS_IDS });
  if (registered.length) await browser.scripting.unregisterContentScripts({ ids: registered.map((s) => s.id) });
  if (!cfg.adblock) return;

  const api = ['/ubol/js/css-api.js', '/ubol/js/isolated-api.js'];
  const paused = hostMatches(cfg.paused);
  const scripts: chrome.scripting.RegisteredContentScript[] = [{
    id: CS_IDS[0],
    js: [...api, ...m.specific.map((id) => `/ubol/specific/${id}.js`), '/ubol/js/css-specific.js'],
    matches: ['<all_urls>'],
    allFrames: true,
    runAt: 'document_start',
    ...(paused.length && { excludeMatches: paused }),
  }];
  if (cfg.genericCosmetic) {
    const details = new Map(await getJSON<[string, { unhide?: string[] }][]>('/ubol/generic-details.json'));
    const unhide = m.generic.flatMap((id) => details.get(id)?.unhide ?? []);
    scripts.push({
      id: CS_IDS[1],
      js: [...api, ...m.generic.map((id) => `/ubol/generic/${id}.js`), '/ubol/js/css-generic.js'],
      matches: ['<all_urls>'],
      allFrames: true,
      runAt: 'document_idle',
      excludeMatches: [...paused, ...hostMatches(unhide)],
    });
  }
  await browser.scripting.registerContentScripts(scripts);
}

/** Messages sent by uBOL's cosmetic scripts. Returns true if handled. */
export function onCosmeticMessage(msg: any, sender: chrome.runtime.MessageSender, reply: (r?: unknown) => void): boolean {
  const tabId = sender.tab?.id;
  if (tabId == null || typeof msg?.what !== 'string') return false;
  const target = { tabId, frameIds: [sender.frameId ?? 0] };
  if (msg.what === 'insertCSS') {
    browser.scripting.insertCSS({ target, css: msg.css, origin: 'USER' }).catch(() => {});
    reply();
    return true;
  }
  if (msg.what === 'injectCSSProceduralAPI') {
    browser.scripting
      .executeScript({ target, files: ['/ubol/js/css-procedural-api.js'], injectImmediately: true })
      .catch(() => {})
      .finally(() => reply());
    return true;
  }
  return false;
}

export async function togglePause(hostname: string) {
  const cfg = await getSettings();
  const paused = cfg.paused.includes(hostname) ? cfg.paused.filter((h) => h !== hostname) : [...cfg.paused, hostname];
  await saveSettings({ ...cfg, paused });
}
