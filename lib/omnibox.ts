import { browser } from 'wxt/browser';
import { activeTab, fakeFill } from './actions';
import { setOdooDebug, type DebugMode } from './odoo';
import { pictureInPicture } from './pip';
import { getGroups, removeTab, stashScope } from './stash';

// Address-bar keyword: type `aio`, space, then a command or words from a stashed tab's title/URL.
export const COMMANDS = [
  ['stash', 'Stash all tabs in this window'],
  ['stash tab', 'Stash this tab'],
  ['stash others', 'Stash all other tabs'],
  ['pip', 'Picture-in-Picture for the video on this page'],
  ['fill', 'Fake-fill all inputs on this page'],
  ['odoo', 'Odoo: cycle debug mode'],
  ['odoo off', 'Odoo: debug off'],
  ['odoo debug', 'Odoo: debug=1'],
  ['odoo assets', 'Odoo: debug=assets'],
  ['tech', 'Show the toolbar popup (technologies, pixels…)'],
  ['stashed', 'Open Stash & Settings'],
] as const;

const ODOO: Record<string, DebugMode> = { off: '', debug: '1', assets: 'assets' };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);

/** Commands whose name starts with what was typed. Pure, for tests. */
export const matchCommands = (text: string) => {
  const t = text.trim().toLowerCase();
  if (!t) return [...COMMANDS];
  const prefix = COMMANDS.filter(([c]) => c.startsWith(t));
  return prefix.length ? prefix : COMMANDS.filter(([c]) => t.startsWith(`${c} `)); // e.g. "odoo xyz" still offers "odoo"
};
/** True when every typed word appears in the title or URL. Pure, for tests. */
export const matchesTab = (text: string, tab: { url: string; title: string }) => {
  const hay = `${tab.title} ${tab.url}`.toLowerCase();
  return words(text).every((w) => hay.includes(w));
};

async function stashMatches(text: string) {
  if (!words(text).length) return [];
  return (await getGroups()).flatMap((g) => g.tabs.filter((t) => matchesTab(text, t)).map((t) => ({ group: g, tab: t })));
}

/** Returns true if `text` was a command and it ran. */
async function runCommand(text: string): Promise<boolean> {
  const [cmd, arg] = words(text);
  const tab = await activeTab();
  switch (cmd) {
    case 'stash':
      await stashScope(arg === 'tab' ? 'tab' : arg === 'others' ? 'others' : 'window');
      return true;
    case 'pip':
      if (tab?.id) await pictureInPicture(tab.id);
      return true;
    case 'fill':
      if (tab?.id) await fakeFill(tab.id, 'all');
      return true;
    case 'odoo':
      if (tab) await setOdooDebug(tab, arg in ODOO ? ODOO[arg] : undefined);
      return true;
    case 'tech':
      await browser.action.openPopup().catch(() => {});
      return true;
    case 'stashed':
      await browser.runtime.openOptionsPage();
      return true;
  }
  return false;
}

export function registerOmnibox() {
  browser.omnibox.setDefaultSuggestion({ description: 'All-in-One: type a command (stash, pip, fill, odoo, tech) or words to find a stashed tab' });

  browser.omnibox.onInputChanged.addListener(async (text, suggest) => {
    const cmds = matchCommands(text).map(([c, d]) => ({ content: c, description: `<match>${esc(c)}</match> <dim>— ${esc(d)}</dim>` }));
    const tabs = (await stashMatches(text)).slice(0, 8).map(({ tab }) => ({
      content: tab.url,
      description: `${esc(tab.title)} <url>${esc(tab.url)}</url> <dim>(stashed)</dim>`,
    }));
    suggest([...cmds, ...tabs].filter((s) => s.content !== text.trim()).slice(0, 10));
  });

  browser.omnibox.onInputEntered.addListener(async (text, disposition) => {
    if (await runCommand(text)) return;
    // A stashed tab picked from the list (content = its URL), or the best match for the typed words.
    const exact = /^[a-z]+:\/\//i.test(text) ? (await getGroups()).flatMap((g) => g.tabs.map((t) => ({ group: g, tab: t }))).find((x) => x.tab.url === text) : undefined;
    const hit = exact ?? (await stashMatches(text))[0];
    if (!hit) return browser.runtime.openOptionsPage();
    const url = hit.tab.url;
    if (disposition === 'currentTab') {
      const tab = await activeTab();
      if (tab?.id) await browser.tabs.update(tab.id, { url });
    } else await browser.tabs.create({ url, active: disposition === 'newForegroundTab' });
    await removeTab(hit.group, hit.tab); // opened = taken out of the stash, like clicking it on the Stash page
  });
}
