<script lang="ts">
  import { browser } from 'wxt/browser';
  import { activeTab, fakeFill } from '../../lib/actions';
  import { saveSettings, togglePause } from '../../lib/adblock';
  import { modeFromUrl, setOdooDebug, type DebugMode } from '../../lib/odoo';
  import { pictureInPicture } from '../../lib/pip';
  import { readBaseCode, type BaseCode } from '../../lib/pixel-capture';
  import { groupPixels, NAMES, validate, type PixelEvent } from '../../lib/pixels';
  import { clearRefresh, MIN_SECONDS, setRefresh } from '../../lib/refresh';
  import { stashScope } from '../../lib/stash';
  import { getSettings, pixelsOf, refreshOf, settings, tabInfo, type Refresh, type Settings, type TabInfo } from '../../lib/storage';
  import { detectTech, loadCategories, type TechResult } from '../../lib/techcollect';

  let tab = $state<chrome.tabs.Tab>();
  let info = $state<TabInfo>({});
  let cfg = $state<Settings>();
  let refresh = $state<Refresh | null>(null);
  let tech = $state<TechResult | null>(null);
  let techError = $state('');
  let cats = $state<Record<string, { name: string; priority: number }>>({});
  let note = $state('');
  let pixels = $state<PixelEvent[]>([]);
  let base = $state<BaseCode | null>(null);
  let open = $state<string | null>(null);
  let seconds = $state(60);
  let hard = $state(false);

  const web = $derived(!!tab?.url && /^https?:/.test(tab.url));
  const host = $derived(web ? new URL(tab!.url!).hostname : '');
  const odooMode = $derived<DebugMode>(tab?.url && info.odoo ? modeFromUrl(tab.url) : '');
  const paused = $derived(!!cfg?.paused.includes(host));
  const pixelGroups = $derived(groupPixels(pixels).map((g) => ({ ...g, issues: validate(g.platform, g.pixelId, g.events) })));
  const silentBase = $derived(
    base
      ? [
          ...(base.meta ?? []).filter((id) => !pixels.some((e) => e.platform === 'meta' && e.pixelId === id)).map((id) => `Meta Pixel ${id}`),
          ...(base.tiktok ?? []).filter((id) => !pixels.some((e) => e.platform === 'tiktok' && e.pixelId === id)).map((id) => `TikTok Pixel ${id}`),
          ...(base.snap && !pixels.some((e) => e.platform === 'snap') ? ['Snap Pixel'] : []),
        ]
      : [],
  );
  const time = (t: number) => new Date(t).toLocaleTimeString([], { hour12: false });
  const keyParams = (e: PixelEvent) =>
    ['value', 'price', 'currency', 'content_ids', 'content_type', 'event_id']
      .filter((k) => e.params[k] !== undefined)
      .map((k) => `${k}=${e.params[k]}`)
      .join(' ');
  const byCategory = $derived.by(() => {
    const groups = new Map<string, NonNullable<TechResult>['detections']>();
    for (const d of tech?.detections ?? []) {
      const name = cats[d.cats[0]]?.name ?? 'Other';
      groups.set(name, [...(groups.get(name) ?? []), d]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b));
  });

  async function load() {
    const forced = new URLSearchParams(location.search).get('tab'); // popup.html?tab=<id> to debug it as a page
    tab = forced ? await browser.tabs.get(Number(forced)) : await activeTab();
    const id = tab?.id;
    if (id == null) return;
    [info, cfg, refresh, cats] = await Promise.all([
      tabInfo(id).getValue(), getSettings(), refreshOf(id).getValue(), loadCategories(),
    ]);
    if (refresh) ({ seconds, hard } = refresh);
    if (web) {
      const item = pixelsOf(id);
      pixels = await item.getValue();
      item.watch((v) => (pixels = v ?? []));
      readBaseCode(id).then((b) => (base = b)).catch(() => {});
    }
    if (web) detectTech(tab!).then((r) => (tech = r)).catch((e) => (techError = String(e.message ?? e)));
  }
  load();

  const run = (fn: () => Promise<unknown>) => async () => {
    note = '';
    try {
      const r = await fn();
      if (typeof r === 'string') note = r;
    } catch (e) {
      note = (e as Error).message;
    }
  };

  async function applyRefresh(on: boolean) {
    if (on) await setRefresh(tab!.id!, seconds, hard);
    else await clearRefresh(tab!.id!);
    refresh = await refreshOf(tab!.id!).getValue();
  }

  async function toggleAdblock() {
    await saveSettings({ ...cfg!, adblock: !cfg!.adblock });
    cfg = await getSettings();
  }
</script>

<main>
  <header class="row">
    <strong class="host">{host || 'All-in-One'}</strong>
    <button title="Open stash & settings" onclick={() => browser.runtime.openOptionsPage()}>⚙</button>
  </header>

  {#if note}<section class="note">{note}</section>{/if}

  {#if info.odoo}
    <section>
      <h2>Odoo debug</h2>
      <div class="row">
        {#each [['', 'Off'], ['1', 'Debug'], ['assets', 'Assets']] as [mode, label]}
          <button aria-pressed={odooMode === mode} onclick={run(() => setOdooDebug(tab!, mode as DebugMode))}>{label}</button>
        {/each}
      </div>
    </section>
  {/if}

  <section>
    <h2>Page</h2>
    <div class="row">
      <button disabled={!web} onclick={run(() => pictureInPicture(tab!.id!))}>Picture-in-Picture</button>
      <button disabled={!web} onclick={run(() => fakeFill(tab!.id!, 'all'))}>Fake fill</button>
    </div>
  </section>

  <section>
    <h2>Stash tabs</h2>
    <div class="row">
      <button onclick={run(() => stashScope('tab'))}>This tab</button>
      <button onclick={run(() => stashScope('others'))}>Others</button>
      <button onclick={run(() => stashScope('window'))}>All in window</button>
    </div>
  </section>

  <section>
    <h2>Auto refresh</h2>
    <div class="row">
      <input type="number" min={MIN_SECONDS} step="10" bind:value={seconds} style="width:5em" /> s
      <label><input type="checkbox" bind:checked={hard} /> hard</label>
      {#if refresh}
        <button aria-pressed="true" onclick={() => applyRefresh(false)}>Every {refresh.seconds}s · stop</button>
      {:else}
        <button disabled={!web} onclick={() => applyRefresh(true)}>Start</button>
      {/if}
    </div>
  </section>

  {#if cfg}
    <section>
      <h2>Ad blocker</h2>
      <div class="row">
        <button aria-pressed={cfg.adblock} onclick={toggleAdblock}>{cfg.adblock ? 'On' : 'Off'}</button>
        {#if web && cfg.adblock}
          <button aria-pressed={paused} onclick={async () => { await togglePause(host); cfg = await getSettings(); }}>
            {paused ? `Paused on ${host}` : 'Pause on this site'}
          </button>
        {/if}
      </div>
    </section>
  {/if}

  {#if web && (pixelGroups.length || silentBase.length)}
    <section>
      <h2>Pixels</h2>
      {#if cfg?.adblock && !paused}
        <p class="muted">Ad blocker is on here and blocks most pixels. <button class="link" onclick={async () => { await togglePause(host); cfg = await getSettings(); browser.tabs.reload(tab!.id!); }}>Pause & reload</button></p>
      {/if}
      {#each silentBase as name}
        <p class="issue warn">{name}: base code loaded but no event requests seen</p>
      {/each}
      {#each pixelGroups as g (g.platform + g.pixelId)}
        <div class="pixel">
          <button class="pixel-head" onclick={() => (open = open === g.platform + g.pixelId ? null : g.platform + g.pixelId)}>
            <span class="dot {g.issues.some((i) => i.level === 'error') ? 'error' : g.issues.some((i) => i.level === 'warn') ? 'warn' : 'ok'}"></span>
            <strong class="nowrap">{NAMES[g.platform]}</strong> <span class="muted pid" title={g.pixelId}>{g.pixelId}</span>
            <span class="muted count">{g.events.length} event{g.events.length === 1 ? '' : 's'}</span>
          </button>
          {#each g.issues.filter((i) => i.level !== 'info') as i}<p class="issue {i.level}">{i.text}</p>{/each}
          {#if open === g.platform + g.pixelId}
            {#each g.issues.filter((i) => i.level === 'info') as i}<p class="issue info">{i.text}</p>{/each}
            <ul class="events">
              {#each g.events as e}
                <li title={JSON.stringify(e.params, null, 1)}>
                  <span class="st {e.status ?? 'pending'}">{e.status === 'sent' ? '✓' : e.status ? '✗' : '…'}</span>
                  <span class="muted">{time(e.time)}</span> <strong>{e.event}</strong> <span class="muted">{keyParams(e)}</span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      {/each}
    </section>
  {/if}

  {#if web}
    <section>
      <h2>Technologies {#if tech}<button class="link" onclick={async () => (tech = await detectTech(tab!, true))}>↻</button>{/if}</h2>
      {#if techError}<p class="muted">{techError}</p>
      {:else if !tech}<p class="muted">Detecting…</p>
      {:else if !tech.detections.length}<p class="muted">Nothing detected</p>
      {:else}
        <dl>
          {#each byCategory as [cat, list]}
            <dt>{cat}</dt>
            <dd>
              {#each list as d, i}<a href={d.website} target="_blank">{d.name}</a>{#if d.version}<span class="muted"> {d.version}</span>{/if}{i < list.length - 1 ? ', ' : ''}{/each}
            </dd>
          {/each}
        </dl>
      {/if}
      {#if tech?.wp}
        <h2>WordPress</h2>
        {#each tech.wp.themes as t}
          <p>
            Theme: <a href={t.uri || `https://wordpress.org/themes/${t.slug}/`} target="_blank">{t.name ?? t.slug}</a>
            {#if t.version}<span class="muted">{t.version}</span>{/if}
            {#if t.author}<span class="muted">by {t.author}</span>{/if}
            {#if t.parent}<span class="muted">(child of {t.parent})</span>{/if}
          </p>
        {/each}
        {#if tech.wp.plugins.length}
          <p>Plugins:
            {#each tech.wp.plugins as p, i}<a href={`https://wordpress.org/plugins/${p}/`} target="_blank">{p}</a>{i < tech.wp.plugins.length - 1 ? ', ' : ''}{/each}
          </p>
        {/if}
      {/if}
    </section>
  {/if}
</main>

<style>
  main { width: 380px; max-height: 580px; overflow: auto; }
  header { padding: 8px 12px; justify-content: space-between; }
  .host { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 280px; }
  .note { color: #c33; }
  dl { margin: 0; }
  dt { font-weight: 600; margin-top: 4px; }
  dd { margin: 0 0 2px; }
  p { margin: 4px 0; }
  .link { border: 0; background: none; padding: 0 4px; color: var(--accent); }
  .pixel { margin: 4px 0 8px; }
  .pixel-head { display: flex; gap: 6px; align-items: center; width: 100%; text-align: left; border: 0; background: #8881; }
  .count { margin-left: auto; white-space: nowrap; }
  .nowrap { white-space: nowrap; }
  .pid { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex: none; }
  .dot.ok { background: #2a9d4b; } .dot.warn { background: #d99a00; } .dot.error { background: #d33; }
  .issue { margin: 2px 0 2px 14px; font-size: 12px; }
  .issue.error { color: #d33; } .issue.warn { color: #b07d00; } .issue.info { color: var(--muted); }
  .events { list-style: none; margin: 4px 0 0 14px; padding: 0; font-size: 12px; }
  .events li { padding: 1px 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .st.sent { color: #2a9d4b; } .st.blocked, .st.failed { color: #d33; }
</style>
