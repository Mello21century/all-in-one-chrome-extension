import { defineContentScript } from 'wxt/utils/define-content-script';
import { browser } from 'wxt/browser';

// The only script that runs on every page. Silent (no message, no background wake-up) unless it finds something.
const ODOO = [
  'script[src*="/web/assets/"]', 'link[href*="/web/assets/"]', 'script[src*="web.assets_"]', 'link[href*="web.assets_"]',
  'meta[name="generator"][content^="Odoo"]', 'body.o_web_client',
].join();
const WP = [
  'link[href*="/wp-content/"]', 'script[src*="/wp-content/"]', 'script[src*="/wp-includes/"]', 'link[href*="/wp-includes/"]',
  'meta[name="generator"][content^="WordPress"]', 'link[rel="https://api.w.org/"]',
].join();

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  main() {
    const type = document.contentType;
    const pre = document.body?.childElementCount === 1 ? document.body.querySelector(':scope > pre') : null;
    const json =
      /[/+]json$/.test(type) ||
      (type === 'text/plain' && !!pre && /^\s*[[{]/.test(pre.textContent ?? ''));
    const found = { json, odoo: !!document.querySelector(ODOO), wp: !!document.querySelector(WP) };
    if (found.json || found.odoo || found.wp) browser.runtime.sendMessage({ type: 'detected', ...found }).catch(() => {});
  },
});
