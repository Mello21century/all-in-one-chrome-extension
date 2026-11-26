import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { applyAdblock, onCosmeticMessage } from '../lib/adblock';
import { activeTab, fakeFill, type FillMode } from '../lib/actions';
import { setOdooDebug } from '../lib/odoo';
import { clearPixels, capturePixels } from '../lib/pixel-capture';
import { ENGINES, searchImage, type Engine } from '../lib/image-search';
import { registerOmnibox } from '../lib/omnibox';
import { pictureInPicture } from '../lib/pip';
import { clearRefresh, onRefreshAlarm } from '../lib/refresh';
import { migrateLocalStash, stashScope } from '../lib/stash';
import { forgetTab, settings, tabInfo } from '../lib/storage';

const BADGE = { odoo: ['O', '#714B67'], wp: ['WP', '#21759B'] } as const;

export default defineBackground(() => {
  // All listeners registered synchronously so the service worker can be woken by any of them.
  browser.runtime.onInstalled.addListener(() => {
    applyAdblock();
    migrateLocalStash();
    browser.contextMenus.removeAll(() => {
      browser.contextMenus.create({ id: 'fill', title: 'Fake fill', contexts: ['page', 'editable'] });
      for (const [id, title] of [['fill-all', 'All inputs'], ['fill-form', 'This form'], ['fill-input', 'This input']]) {
        browser.contextMenus.create({ id, parentId: 'fill', title, contexts: ['page', 'editable'] });
      }
      browser.contextMenus.create({ id: 'stash-tab', title: 'Stash this tab', contexts: ['page'] });
      const img = { contexts: ['image'] as ['image'] }; // http(s), data: (base64) and blob: images
      browser.contextMenus.create({ id: 'img', title: 'Search image', ...img });
      for (const [id, { name }] of Object.entries(ENGINES)) browser.contextMenus.create({ id: `img-${id}`, parentId: 'img', title: name, ...img });
      browser.contextMenus.create({ id: 'img-all', parentId: 'img', title: 'All engines', ...img });
    });
  });
  browser.runtime.onStartup.addListener(() => applyAdblock());
  settings.watch(() => applyAdblock()); // settings synced from another device

  browser.runtime.onMessage.addListener((msg, sender, reply) => {
    if (onCosmeticMessage(msg, sender, reply)) return true;
    if (msg?.type === 'apply-settings') {
      applyAdblock().finally(() => reply());
      return true;
    }
    const tabId = sender.tab?.id;
    if (tabId == null) return;
    if (msg?.type === 'json-global') {
      browser.scripting.executeScript({
        target: { tabId, frameIds: [sender.frameId ?? 0] },
        world: 'MAIN',
        func: () => {
          (window as any).json = JSON.parse(document.getElementById('aio-raw')!.textContent!);
          console.log('All-in-One: type "json" to inspect the parsed response');
        },
      });
      return;
    }
    if (msg?.type !== 'detected') return;
    const { json, odoo, wp } = msg as { json: boolean; odoo: boolean; wp: boolean };
    tabInfo(tabId).setValue({ json, odoo, wp });
    const badge = odoo ? BADGE.odoo : wp ? BADGE.wp : null;
    if (badge) {
      browser.action.setBadgeText({ tabId, text: badge[0] });
      browser.action.setBadgeBackgroundColor({ tabId, color: badge[1] });
    }
    if (json) browser.scripting.executeScript({ target: { tabId, frameIds: [sender.frameId ?? 0] }, files: ['/json-viewer.js'] });
  });

  browser.commands.onCommand.addListener(async (command, tab) => {
    tab ??= await activeTab();
    if (!tab?.id) return;
    if (command === 'odoo-debug') return setOdooDebug(tab);
    if (command === 'pip') return pictureInPicture(tab.id);
    if (command.startsWith('fill-')) return fakeFill(tab.id, command.slice(5) as FillMode);
    if (command === 'stash-window') return stashScope('window');
    if (command === 'stash-tab') return stashScope('tab');
  });

  browser.contextMenus.onClicked.addListener((info, tab) => {
    const id = String(info.menuItemId);
    if (!tab?.id) return;
    if (id.startsWith('fill-')) fakeFill(tab.id, id.slice(5) as FillMode, info.frameId);
    if (id === 'stash-tab') stashScope('tab');
    if (id.startsWith('img-') && info.srcUrl) {
      const engines = (id === 'img-all' ? Object.keys(ENGINES) : [id.slice(4)]) as Engine[];
      searchImage(info.srcUrl, engines, tab, info.frameId);
    }
  });

  capturePixels();
  registerOmnibox();

  browser.alarms.onAlarm.addListener((a) => onRefreshAlarm(a.name));

  browser.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status !== 'loading') return;
    clearPixels(tabId); // new page load (incl. reload): start a fresh pixel log
    if (change.url) tabInfo(tabId).removeValue();
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    clearRefresh(tabId);
    forgetTab(tabId);
  });
});
