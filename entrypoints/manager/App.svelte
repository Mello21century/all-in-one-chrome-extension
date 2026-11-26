<script lang="ts">
  import { browser } from 'wxt/browser';
  import { fromOneTabText, getGroups, importGroups, migrateLocalStash, removeGroup, removeTab, toOneTabText, watchStash } from '../../lib/stash';
  import { saveSettings as saveAndApply } from '../../lib/adblock';
  import { getSettings, repairSettings, settings, type Settings, type StashGroup, type StashTab } from '../../lib/storage';

  let groups = $state<StashGroup[]>([]);
  let cfg = $state<Settings>();
  let io = $state('');
  let ioNote = $state('');
  let showIo = $state(false);

  const reload = () => getGroups().then((v) => (groups = v));
  migrateLocalStash().finally(reload);
  watchStash(reload); // also fires when Chrome Sync brings changes from another device
  getSettings().then((v) => (cfg = v));
  settings.watch((v) => (cfg = repairSettings(v)));

  const total = $derived(groups.reduce((n, g) => n + g.tabs.length, 0));
  const favicon = (url: string) => `/_favicon/?pageUrl=${encodeURIComponent(url)}&size=16`;

  async function openTab(g: StashGroup, t: StashTab, e: MouseEvent) {
    e.preventDefault();
    await browser.tabs.create({ url: t.url, active: false });
    await removeTab(g, t);
  }
  async function restore(g: StashGroup) {
    for (const t of g.tabs) await browser.tabs.create({ url: t.url, active: false });
    await removeGroup(g);
  }
  const remove = (g: StashGroup) => (g.tabs.length < 5 || window.confirm(`Delete ${g.tabs.length} tabs?`)) && removeGroup(g);

  async function doImport() {
    const imported = fromOneTabText(io);
    ioNote = `Importing ${imported.reduce((n, g) => n + g.tabs.length, 0)} tabs…`;
    await importGroups(imported);
    ioNote = `Imported ${imported.reduce((n, g) => n + g.tabs.length, 0)} tabs in ${imported.length} groups.`;
    io = '';
  }
  const saveSettings = () => saveAndApply($state.snapshot(cfg!));

  async function doExport() {
    io = toOneTabText(groups);
    const filename = `stash-export-${new Date().toLocaleDateString('sv')}.txt`;
    const url = URL.createObjectURL(new Blob([io], { type: 'text/plain' }));
    const copied = await navigator.clipboard.writeText(io).then(() => true, () => false);
    try {
      const id = await browser.downloads.download({ url, filename, conflictAction: 'uniquify' });
      browser.downloads.onChanged.addListener(function done(d) {
        if (d.id !== id || d.state?.current !== 'complete') return;
        browser.downloads.onChanged.removeListener(done);
        URL.revokeObjectURL(url);
        browser.downloads.show(id); // reveal in Finder
      });
      ioNote = `Exported ${total} tabs to Downloads/${filename}${copied ? ' and copied to the clipboard' : ''}.`;
    } catch (e) {
      ioNote = `Download failed (${(e as Error).message})${copied ? ', but the text was copied to the clipboard' : ''}.`;
    }
  }
  async function importFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    io = await file.text();
    await doImport();
  }
</script>

<main>
  {#if cfg}
    <h1>Settings</h1>
    <section>
      <h2>Ad blocker</h2>
      <label><input type="checkbox" bind:checked={cfg.adblock} onchange={saveSettings} /> Enabled</label><br />
      <label><input type="checkbox" bind:checked={cfg.genericCosmetic} onchange={saveSettings} /> Generic element hiding on every site (hides more leftover ad boxes; turn off to save memory)</label>
      <h2 style="margin-top:8px">Paused sites</h2>
      {#each cfg.paused as h}
        <div class="row">{h} <button class="x" onclick={() => { cfg!.paused = cfg!.paused.filter((x) => x !== h); saveSettings(); }}>×</button></div>
      {:else}<p class="muted">None</p>{/each}
    </section>
    <section>
      <h2>Shortcuts</h2>
      <button onclick={() => browser.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Edit keyboard shortcuts</button>
    </section>
  {/if}

  <h1>Stash <span class="muted">{total} tabs</span></h1>
  <div class="row">
    <button onclick={() => { showIo = !showIo; io = ''; ioNote = ''; }}>Import / export</button>
  </div>
  {#if showIo}
    <section>
      <p class="muted">OneTab format: one <code>url | title</code> per line, blank line between groups. Paste OneTab's export here to import.</p>
      <textarea bind:value={io} rows="10"></textarea>
      <div class="row">
        <button onclick={doExport} disabled={!total}>Export all (download + copy)</button>
        <button onclick={doImport} disabled={!io.trim()}>Import pasted text</button>
        <label class="file">Import from file <input type="file" accept=".txt,text/plain" onchange={importFile} /></label>
      </div>
      {#if ioNote}<p class="ok">{ioNote}</p>{/if}
    </section>
  {/if}

  {#each groups as g (g.id)}
    <section>
      <div class="row">
        <strong>{g.tabs.length} tabs</strong>
        <span class="muted">{new Date(g.created).toLocaleString()}</span>
        <button onclick={() => restore(g)}>Restore all</button>
        <button onclick={() => remove(g)}>Delete</button>
      </div>
      <ul>
        {#each g.tabs as t}
          <li>
            <img src={favicon(t.url)} alt="" width="16" height="16" />
            <a href={t.url} onclick={(e) => openTab(g, t, e)} title={t.url}>{t.title}</a>
            <button class="x" title="Remove" onclick={() => removeTab(g, t)}>×</button>
          </li>
        {/each}
      </ul>
    </section>
  {:else}
    <p class="muted">Nothing stashed. Use the toolbar popup or Alt+Shift+1. Stashed tabs are kept in Bookmarks › Other bookmarks › All-in-One Stash and sync with your Chrome account.</p>
  {/each}

</main>

<style>
  main { max-width: 900px; margin: 24px auto; padding: 0 16px; }
  h1 { font-size: 21px; }
  ul { list-style: none; padding: 0; margin: 6px 0 0; }
  li { display: flex; gap: 8px; align-items: center; padding: 2px 0; }
  li a { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .x { border: 0; background: none; padding: 0 4px; color: var(--muted); }
  li .x { visibility: hidden; }
  li:hover .x { visibility: visible; }
  textarea { width: 100%; box-sizing: border-box; }
  .file { position: relative; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: #8881; cursor: pointer; }
  .file input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
  .ok { color: #2a9d4b; }
</style>
