// Wappalyzer-compatible matcher for webappanalyzer signatures. Pure: no browser APIs.

type Many<T> = T | T[];
type DomCheck = { exists?: string; text?: string; attributes?: Record<string, string>; properties?: Record<string, string> };
export type Tech = {
  cats: number[];
  website?: string;
  implies?: Many<string>;
  excludes?: Many<string>;
  requires?: Many<string>;
  requiresCategory?: Many<number>;
  url?: Many<string>;
  html?: Many<string>;
  scriptSrc?: Many<string>;
  meta?: Record<string, Many<string>>;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
  js?: Record<string, string>;
  dom?: Many<string> | Record<string, DomCheck>;
};
/** What a page element matched by a selector looks like (first few nodes per selector). */
export type DomNode = { text: string; attributes: Record<string, string>; properties: Record<string, string> };
export type Signals = {
  url: string;
  html: string;
  scriptSrc: string[];
  meta: Record<string, string[]>;
  headers: Record<string, string[]>;
  cookies: Record<string, string[]>;
  js: Record<string, Record<string, string>>; // tech -> path -> stringified value
  dom: Record<string, Record<string, DomNode[]>>; // tech -> selector -> nodes
};
export type Detection = { name: string; version: string; confidence: number; cats: number[]; website?: string };

type Pattern = { regex: RegExp; version: string; confidence: number };
const NEVER = /(?!)/;
const cache = new Map<string, Pattern>();
const many = <T>(v: Many<T> | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

export function parsePattern(raw: string): Pattern {
  let p = cache.get(raw);
  if (p) return p;
  const [value, ...attrs] = String(raw).split('\\;');
  const meta: Record<string, string> = {};
  for (const a of attrs) {
    const i = a.indexOf(':');
    meta[a.slice(0, i)] = a.slice(i + 1);
  }
  let regex = NEVER;
  try {
    regex = new RegExp(value.replace('/', '\\/'), 'i');
  } catch {
    // ponytail: a few signatures use non-JS regex syntax; they simply never match
  }
  p = { regex, version: meta.version ?? '', confidence: meta.confidence ? parseInt(meta.confidence, 10) : 100 };
  cache.set(raw, p);
  return p;
}

export function resolveVersion(p: Pattern, subject: string): string {
  if (!p.version) return '';
  const m = p.regex.exec(subject);
  if (!m) return '';
  let v = p.version;
  m.forEach((group, i) => {
    const ternary = new RegExp(`\\\\${i}\\?([^:]+):(.*)$`).exec(v);
    if (ternary) v = v.replace(ternary[0], group ? ternary[1] : ternary[2]);
    v = v.trim().replace(new RegExp(`\\\\${i}`, 'g'), group ?? '');
  });
  return v.replace(/\\\d/g, '').trim();
}

export function analyze(signals: Signals, techs: Record<string, Tech>): Detection[] {
  const found = new Map<string, Detection>();
  const hit = (name: string, raw: string, subject: string) => {
    const p = parsePattern(raw);
    if (!p.regex.test(subject)) return;
    const d = found.get(name) ?? { name, version: '', confidence: 0, cats: techs[name].cats, website: techs[name].website };
    d.confidence = Math.min(100, d.confidence + p.confidence);
    const v = resolveVersion(p, subject);
    if (v.length > d.version.length) d.version = v;
    found.set(name, d);
  };
  const keyed = (name: string, spec: Record<string, Many<string>> | undefined, values: Record<string, string[]>) => {
    for (const [key, pats] of Object.entries(spec ?? {})) {
      for (const value of values[key.toLowerCase()] ?? []) for (const pat of many(pats)) hit(name, pat, value);
    }
  };

  for (const [name, t] of Object.entries(techs)) {
    for (const pat of many(t.url)) hit(name, pat, signals.url);
    for (const pat of many(t.html)) hit(name, pat, signals.html);
    for (const pat of many(t.scriptSrc)) for (const src of signals.scriptSrc) hit(name, pat, src);
    keyed(name, t.meta, signals.meta);
    keyed(name, t.headers, signals.headers);
    keyed(name, t.cookies, signals.cookies);
    for (const [path, pat] of Object.entries(t.js ?? {})) {
      const v = signals.js[name]?.[path];
      if (v !== undefined) hit(name, pat, v);
    }
    for (const [selector, check] of Object.entries(normalizeDom(t.dom))) {
      for (const node of signals.dom[name]?.[selector] ?? []) {
        if (check.exists !== undefined) hit(name, check.exists, '');
        if (check.text !== undefined) hit(name, check.text, node.text);
        for (const [a, pat] of Object.entries(check.attributes ?? {})) if (a in node.attributes) hit(name, pat, node.attributes[a]);
        for (const [a, pat] of Object.entries(check.properties ?? {})) if (a in node.properties) hit(name, pat, node.properties[a]);
      }
    }
  }

  // implies (transitive), with optional `\;confidence:`
  const queue = [...found.keys()];
  while (queue.length) {
    for (const raw of many(techs[queue.shift()!]?.implies)) {
      const [name, conf] = raw.split('\\;confidence:');
      if (!techs[name] || found.has(name)) continue;
      found.set(name, { name, version: '', confidence: conf ? parseInt(conf, 10) : 100, cats: techs[name].cats, website: techs[name].website });
      queue.push(name);
    }
  }
  for (const d of [...found.values()]) for (const ex of many(techs[d.name].excludes)) found.delete(ex);
  const cats = new Set([...found.values()].flatMap((d) => d.cats));
  for (const d of [...found.values()]) {
    const t = techs[d.name];
    if (many(t.requires).some((r) => !found.has(r)) || many(t.requiresCategory).some((c) => !cats.has(c))) found.delete(d.name);
  }
  return [...found.values()];
}

/** dom may be a selector string/array (existence) or {selector: checks}. */
export function normalizeDom(dom: Tech['dom']): Record<string, DomCheck> {
  if (!dom) return {};
  if (typeof dom === 'string' || Array.isArray(dom)) return Object.fromEntries(many(dom).map((s) => [s, { exists: '' }]));
  return dom;
}
