import { defineConfig } from 'wxt';
import { readFileSync, existsSync } from 'node:fs';

// Rulesets are produced by `pnpm sync` (scripts/sync-data.mjs).
const ubolManifest = 'public/ubol/rulesets.json';
const rulesets: { id: string; path: string }[] = existsSync(ubolManifest)
  ? JSON.parse(readFileSync(ubolManifest, 'utf8')).network
  : [];

export default defineConfig({
  modules: ['@wxt-dev/module-svelte'],
  imports: false,
  outDir: 'dist', // visible in Finder's file picker (.output is hidden)
  manifest: {
    // Public key → fixed extension ID on every device, so chrome.storage.sync settings follow the account.
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA4qx/752EBejLV1nITRqTQJRXBe+opi8oTFm1u5wNEQ5YLFz0Gl0xMPHbjL3XoijmV1J8Z4aLMedmU6pbAvE+tiQWnujEvpquXmhks2p8/Gyo0zRkZPnWS/MIIS15/28bysC1R7hxwh259C5i/pZkuJm+7zgY3KoxBN0DPhCwo+m2vL124QEAmP2Um4J13BJxhZZDXsuxZtISXFChyw/IakGfFJ5bdM3PbhqBq46gkWcE9Cwpn80emQis72Etn/Iyuk4OfLdTZHPVw+1bseAkd5HS7NwuCngIhpXMDzbkWPs4Qe/gGd96P0TVnGYifx75J84LWnww6oK3S8ml7EPjxQIDAQAB',
    name: 'All-in-One Dev Toolkit',
    description: 'Odoo debug, JSON viewer, PiP, auto refresh, tab stash, fake filler, tech detect, ad blocker.',
    permissions: [
      'storage', 'unlimitedStorage', 'tabs', 'activeTab', 'scripting', 'alarms',
      'contextMenus', 'declarativeNetRequest', 'webRequest', 'downloads', 'bookmarks', 'cookies', 'favicon',
    ],
    host_permissions: ['<all_urls>'],
    action: { default_title: 'All-in-One' },
    omnibox: { keyword: 'aio' },
    options_page: 'manager.html', // "Options" in chrome://extensions; openOptionsPage() reuses one tab
    declarative_net_request: {
      rule_resources: rulesets.map((r) => ({ id: r.id, enabled: true, path: r.path })),
    },
    web_accessible_resources: [
      { resources: ['ubol/war/*'], matches: ['<all_urls>'], use_dynamic_url: true },
    ],
    commands: {
      'odoo-debug': { description: 'Odoo: cycle debug mode', suggested_key: { default: 'Ctrl+Period' } },
      pip: { description: 'Picture-in-Picture', suggested_key: { default: 'Alt+Shift+P' } },
      'fill-all': { description: 'Fake fill: all inputs', suggested_key: { default: 'Alt+Shift+F' } },
      'stash-window': { description: 'Stash all tabs in window', suggested_key: { default: 'Alt+Shift+1' } },
      'fill-form': { description: 'Fake fill: this form' },
      'fill-input': { description: 'Fake fill: this input' },
      'stash-tab': { description: 'Stash this tab' },
    },
  },
});
