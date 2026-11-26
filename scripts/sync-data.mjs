// Pulls third-party data into public/ (both GPL-3.0):
//  - uBlock Origin Lite rulesets + cosmetic runtime, copied from the locally installed uBOL
//    (Chrome keeps it updated). Override with UBOL_DIR=/path/to/ubol/version.
//  - webappanalyzer technology signatures from GitHub.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const UBOL_ID = 'ddkjiahejlhfcafbddmgiahcphecmpfh';

function findUbol() {
  if (process.env.UBOL_DIR) return process.env.UBOL_DIR;
  const chrome = join(homedir(), 'Library/Application Support/Google/Chrome');
  for (const profile of readdirSync(chrome)) {
    const dir = join(chrome, profile, 'Extensions', UBOL_ID);
    if (!existsSync(dir)) continue;
    const versions = readdirSync(dir).filter((v) => existsSync(join(dir, v, 'manifest.json'))).sort();
    if (versions.length) return join(dir, versions.at(-1));
  }
  throw new Error('uBlock Origin Lite not found. Install it once, or set UBOL_DIR.');
}

function syncUbol() {
  const src = findUbol();
  const out = 'public/ubol';
  rmSync(out, { recursive: true, force: true });
  for (const d of ['main', 'specific', 'generic', 'js', 'war']) mkdirSync(join(out, d), { recursive: true });

  const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
  const ids = manifest.declarative_net_request.rule_resources.filter((r) => r.enabled).map((r) => r.id);
  const details = JSON.parse(readFileSync(join(src, 'rulesets/ruleset-details.json'), 'utf8'));
  const byId = new Map(details.map((d) => [d.id, d]));

  const network = [];
  const specific = [];
  const generic = [];
  for (const id of ids) {
    // Redirect rules point at uBOL's /web_accessible_resources/; we serve them from /ubol/war/.
    const rules = readFileSync(join(src, `rulesets/main/${id}.json`), 'utf8').replaceAll('/web_accessible_resources/', '/ubol/war/');
    writeFileSync(join(out, `main/${id}.json`), rules);
    network.push({ id, path: `ubol/main/${id}.json` });
    const css = byId.get(id)?.css ?? {};
    if (css.specific > 0) {
      cpSync(join(src, `rulesets/scripting/specific/${id}.js`), join(out, `specific/${id}.js`));
      cpSync(join(src, `rulesets/scripting/specific/${id}.json`), join(out, `specific/${id}.json`));
      specific.push(id);
    }
    if (css.generic > 0) {
      cpSync(join(src, `rulesets/scripting/generic/${id}.js`), join(out, `generic/${id}.js`));
      generic.push(id);
    }
  }
  for (const f of ['css-api', 'isolated-api', 'css-specific', 'css-generic', 'css-procedural-api']) {
    cpSync(join(src, `js/scripting/${f}.js`), join(out, `js/${f}.js`));
  }
  cpSync(join(src, 'web_accessible_resources'), join(out, 'war'), { recursive: true });
  cpSync(join(src, 'rulesets/generic-details.json'), join(out, 'generic-details.json'));
  for (const f of readdirSync(src).filter((f) => /^LICENSE/i.test(f))) cpSync(join(src, f), join(out, 'LICENSE.txt'));

  writeFileSync(join(out, 'rulesets.json'), JSON.stringify({ version: manifest.version, network, specific, generic }, null, 1));
  console.log(`uBOL ${manifest.version}: ${network.length} network, ${specific.length} specific, ${generic.length} generic rulesets`);
}

const KEEP = ['cats', 'website', 'implies', 'excludes', 'requires', 'requiresCategory', 'scriptSrc', 'scripts', 'js', 'dom', 'meta', 'headers', 'cookies', 'html', 'text', 'url', 'css'];
const RAW = 'https://raw.githubusercontent.com/enthec/webappanalyzer/main/src';

async function syncTech() {
  const get = async (p) => {
    const r = await fetch(`${RAW}/${p}`);
    if (!r.ok) throw new Error(`${p}: HTTP ${r.status}`);
    return r.json();
  };
  const techs = {};
  for (const letter of ['_', ...'abcdefghijklmnopqrstuvwxyz']) {
    for (const [name, t] of Object.entries(await get(`technologies/${letter}.json`))) {
      techs[name] = Object.fromEntries(KEEP.filter((k) => k in t).map((k) => [k, t[k]]));
    }
  }
  const cats = Object.fromEntries(Object.entries(await get('categories.json')).map(([id, c]) => [id, { name: c.name, priority: c.priority }]));
  mkdirSync('public/tech', { recursive: true });
  writeFileSync('public/tech/technologies.json', JSON.stringify(techs));
  writeFileSync('public/tech/categories.json', JSON.stringify(cats));
  console.log(`webappanalyzer: ${Object.keys(techs).length} technologies`);
}

syncUbol();
await syncTech();
