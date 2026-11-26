import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { browser } from 'wxt/browser';

// Injected by the background only when the sniffer saw a JSON response.
const CSS = `
:root{color-scheme:light dark;--k:#881391;--s:#1a1aa6;--n:#1c00cf;--b:#0d22aa;--m:#888}
@media (prefers-color-scheme:dark){:root{--k:#e36eec;--s:#8fc6ff;--n:#9980ff;--b:#ff9d5c;--m:#999}}
body{margin:0;font:14px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}
#aio-bar{position:sticky;top:0;display:flex;gap:4px;padding:6px 10px;background:Canvas;border-bottom:1px solid #8884;z-index:1}
#aio-bar button{font:inherit;padding:2px 10px;border:1px solid #8886;border-radius:4px;background:none;color:inherit;cursor:pointer}
#aio-bar button[aria-pressed=true]{background:#8883}
#aio-tree,#aio-raw{padding:8px 14px;margin:0;white-space:pre-wrap;word-break:break-all}
.e{display:block;padding-left:1.4em;position:relative}.e>.t{position:absolute;left:0;width:1.2em;cursor:pointer;color:var(--m);user-select:none}
.k{color:var(--k)}.s{color:var(--s)}.n{color:var(--n)}.b{color:var(--b)}.m{color:var(--m)}
.c>.i{display:none}.c>.m.x{display:inline}.m.x{display:none;cursor:pointer}
`;

const span = (cls: string, text: string) => Object.assign(document.createElement('span'), { className: cls, textContent: text });

function node(value: unknown, key: string | null, depth: number, eagerDepth: number): HTMLElement {
  const row = document.createElement('span');
  row.className = 'e';
  if (key !== null) row.append(span('k', JSON.stringify(key)), ': ');
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string' && /^(https?:\/\/|\/)\S+$/.test(value)) {
      const a = Object.assign(document.createElement('a'), { href: value, textContent: JSON.stringify(value), className: 's' });
      row.append(a);
    } else row.append(span(typeof value === 'string' ? 's' : typeof value === 'number' ? 'n' : 'b', JSON.stringify(value)));
    return row;
  }
  const isArr = Array.isArray(value);
  const entries = isArr ? value.map((v, i) => [null, v] as const) : Object.entries(value);
  const [open, close] = isArr ? ['[', ']'] : ['{', '}'];
  if (!entries.length) return row.append(open + close), row;

  const toggle = span('t', '▾');
  const inner = document.createElement('span');
  inner.className = 'i';
  const fill = () => {
    if (inner.childElementCount) return;
    entries.forEach(([k, v], i) => {
      const child = node(v, k as string | null, depth + 1, eagerDepth);
      if (i < entries.length - 1) child.append(',');
      inner.append(child);
    });
  };
  const flip = () => {
    fill();
    toggle.textContent = row.classList.toggle('c') ? '▸' : '▾';
  };
  toggle.onclick = flip;
  const more = span('m x', ` … ${entries.length} ${entries.length === 1 ? 'item' : 'items'} `);
  more.onclick = flip;
  row.prepend(toggle);
  row.append(open, more, inner, close);
  if (depth < eagerDepth) fill();
  else row.classList.add('c'), (toggle.textContent = '▸');
  return row;
}

export default defineUnlistedScript(() => {
  if (document.getElementById('aio-bar')) return;
  const text = document.body.textContent ?? '';
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return;
  }
  const sheet = new CSSStyleSheet(); // adopted sheets are not blocked by page CSP
  sheet.replaceSync(CSS);
  document.adoptedStyleSheets = [sheet];

  const raw = Object.assign(document.createElement('pre'), { id: 'aio-raw', textContent: text, hidden: true });
  const tree = document.createElement('div');
  tree.id = 'aio-tree';
  // ponytail: render everything for small docs, 2 levels for big ones (rest renders on expand)
  tree.append(node(data, null, 0, text.length < 300_000 ? Infinity : 2));

  const bar = document.createElement('div');
  bar.id = 'aio-bar';
  const btn = (label: string, on: () => void) => {
    const b = Object.assign(document.createElement('button'), { textContent: label, onclick: on });
    bar.append(b);
    return b;
  };
  const fmt = btn('Formatted', () => show(false));
  const rawBtn = btn('Raw', () => show(true));
  btn('Copy', () => navigator.clipboard.writeText(text));
  const show = (r: boolean) => {
    raw.hidden = !r;
    tree.hidden = r;
    fmt.ariaPressed = String(!r);
    rawBtn.ariaPressed = String(r);
  };
  show(false);
  document.body.replaceChildren(bar, tree, raw);
  browser.runtime.sendMessage({ type: 'json-global' }).catch(() => {});
});
