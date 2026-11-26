# All-in-One Dev Toolkit (personal Chrome extension)

Odoo debug · JSON viewer · Picture-in-Picture · tab auto refresh · tab stash (OneTab) · fake form filler · tech + WordPress detection · Meta/TikTok/Snap pixel checker · image search (right-click) · ad blocker (uBlock Origin Lite rules).

Only a ~4 KB sniffer runs on every page, and it stays silent unless the page is JSON, Odoo or WordPress. Everything else is injected on demand.

## Install / update
```sh
pnpm install
pnpm sync    # copies uBOL rules from your installed uBlock Origin Lite + downloads webappanalyzer data
pnpm build
```
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and pick `dist/chrome-mv3`.
3. To update later: run `pnpm sync && pnpm build`, then click the reload icon on the extension's card. Saved tabs and settings are kept.

`pnpm sync` needs uBlock Origin Lite installed in any Chrome profile, or set `UBOL_DIR=/path/to/ubol/<version>`. Once synced, you can uninstall uBOL.

## Sync between devices
- The extension ID is fixed (`pfiajjaibecjnnecjhlcajnjijecnlim`, from `key` in `wxt.config.ts`), so it's the same on every Mac.
- Settings use `chrome.storage.sync`; stashed tabs live in **Bookmarks › Other bookmarks › All-in-One Stash**. Both sync through your Chrome account when Chrome Sync is on (bookmarks + extensions/settings).
- On another device: clone, `pnpm install && pnpm sync && pnpm build`, then Load unpacked.

## Shortcuts
`Ctrl+.` Odoo debug cycle · `Alt+Shift+P` PiP · `Alt+Shift+F` fake fill · `Alt+Shift+1` stash window.
More are available at `chrome://extensions/shortcuts`. Fake fill this form/input is also on the right-click menu.

## Dev
`pnpm dev` (hot reload) · `pnpm test` · `pnpm check`.
Open `popup.html?tab=<tabId>` in a tab to debug the popup against a specific tab.

## License
GPL-3.0-or-later. It bundles uBOL rulesets/cosmetic runtime and webappanalyzer data, both GPL-3.0.
