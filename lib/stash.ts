import { browser } from 'wxt/browser';
import { repairStash, type StashGroup, type StashTab } from './storage';

// Stashed tabs live in a bookmarks folder ("Other bookmarks › All-in-One Stash"), one subfolder
// per group, so Chrome Sync carries them to every device on the account with no size limit.
const ROOT_TITLE = 'All-in-One Stash';
const stashable = (t: chrome.tabs.Tab) => !t.pinned && !!t.url && /^(https?|file|ftp):/.test(t.url);

export const managerUrl = () => browser.runtime.getURL('/manager.html');

let rootId: Promise<string> | undefined;
/** The stash folder; found by title so an existing synced folder is reused on a new device. */
export function stashRoot(): Promise<string> {
  return (rootId ??= (async () => {
    const [tree] = await browser.bookmarks.getTree();
    const other = tree.children!.find((c) => c.id === '2') ?? tree.children!.at(-1)!; // "Other bookmarks"
    const found = (await browser.bookmarks.getChildren(other.id)).find((c) => !c.url && c.title === ROOT_TITLE);
    return (found ?? (await browser.bookmarks.create({ parentId: other.id, title: ROOT_TITLE }))).id;
  })().catch((e) => {
    rootId = undefined;
    throw e;
  }));
}

export async function getGroups(): Promise<StashGroup[]> {
  const [root] = await browser.bookmarks.getSubTree(await stashRoot());
  return (root.children ?? [])
    .filter((f) => !f.url)
    .map((f) => ({
      id: f.id,
      created: f.dateAdded ?? 0,
      tabs: (f.children ?? []).filter((b) => b.url).map((b) => ({ id: b.id, url: b.url!, title: b.title || b.url! })),
    }))
    .filter((g) => g.tabs.length);
}

const groupTitle = (created: number) => new Date(created).toLocaleString('sv').slice(0, 16);

/** Adds a group as the first (newest) folder. */
export async function addGroup(tabs: StashTab[], created = Date.now()) {
  const folder = await browser.bookmarks.create({ parentId: await stashRoot(), index: 0, title: groupTitle(created) });
  for (const t of tabs) await browser.bookmarks.create({ parentId: folder.id, title: t.title, url: t.url });
}

/** Imports in reverse so the first group of the text ends up on top. */
export async function importGroups(groups: StashGroup[]) {
  for (const g of [...groups].reverse()) await addGroup(g.tabs, g.created);
}

export async function removeTab(group: StashGroup, tab: StashTab) {
  if (group.tabs.length <= 1) return browser.bookmarks.removeTree(group.id);
  if (tab.id) await browser.bookmarks.remove(tab.id);
}
export const removeGroup = (group: StashGroup) => browser.bookmarks.removeTree(group.id);

/** Calls back (debounced) whenever bookmarks change, e.g. a sync from another device. */
export function watchStash(cb: () => void) {
  let t: ReturnType<typeof setTimeout>;
  const fire = () => {
    clearTimeout(t);
    t = setTimeout(cb, 150);
  };
  const events = [browser.bookmarks.onCreated, browser.bookmarks.onRemoved, browser.bookmarks.onChanged, browser.bookmarks.onMoved];
  events.forEach((e) => (e as unknown as chrome.events.Event<() => void>).addListener(fire));
}

/** Saves tabs as a new group and closes them (OneTab behaviour). */
export async function stashTabs(tabs: chrome.tabs.Tab[]) {
  const keep = tabs.filter(stashable);
  if (!keep.length) return;
  await addGroup(keep.map((t) => ({ url: t.url!, title: t.title || t.url! })));
  await browser.runtime.openOptionsPage(); // focuses the one manager tab, or opens it
  await browser.tabs.remove(keep.map((t) => t.id!));
}

export async function stashScope(scope: 'tab' | 'window' | 'others') {
  const tabs = await browser.tabs.query({ currentWindow: true });
  const active = tabs.find((t) => t.active);
  const pick = scope === 'tab' ? (active ? [active] : []) : scope === 'others' ? tabs.filter((t) => !t.active) : tabs;
  await stashTabs(pick);
}

/** One-time move of groups saved in extension storage by older builds into the bookmarks folder. */
export async function migrateLocalStash() {
  const { 'aio.stash': old } = await browser.storage.local.get('aio.stash');
  if (!old) return;
  await importGroups(repairStash(old as StashGroup[]));
  await browser.storage.local.remove(['aio.stash', 'aio.stash$']);
}

// OneTab export format: one `url | title` per line, groups separated by a blank line.
export const toOneTabText = (groups: StashGroup[]) =>
  groups.map((g) => g.tabs.map((t) => `${t.url} | ${t.title}`).join('\n')).join('\n\n');

export function fromOneTabText(text: string, now = Date.now()): StashGroup[] {
  return text
    .split(/\r?\n\s*\r?\n/)
    .map((block) =>
      block
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line): StashTab => {
          const i = line.indexOf(' | ');
          const url = i === -1 ? line : line.slice(0, i);
          return { url, title: i === -1 ? url : line.slice(i + 3) };
        })
        .filter((t) => URL.canParse(t.url)),
    )
    .filter((tabs) => tabs.length)
    .map((tabs, i) => ({ id: crypto.randomUUID(), created: now - i, tabs }));
}
