import { describe, expect, it } from 'vitest';
import { debugUrl, modeFromUrl, nextMode } from '../lib/odoo';
import { analyze, parsePattern, resolveVersion, type Signals, type Tech } from '../lib/tech';
import { fromOneTabText, toOneTabText } from '../lib/stash';
import { classify } from '../lib/fill-classify';
import { parseAssets, parseThemeHeader } from '../lib/wordpress';

describe('odoo', () => {
  it('reads and writes debug mode', () => {
    expect(modeFromUrl('https://x.odoo.com/web#a=1')).toBe('');
    expect(modeFromUrl('https://x/odoo?debug=0')).toBe('');
    expect(modeFromUrl('https://x/odoo?debug=1')).toBe('1');
    expect(modeFromUrl('https://x/odoo?debug=assets,tests')).toBe('assets');
    expect(debugUrl('https://x/web?a=b#menu=1', 'assets', false)).toBe('https://x/web?a=b&debug=assets#menu=1');
    expect(debugUrl('https://x/web?debug=1', '', false)).toBe('https://x/web?debug=0');
    expect(debugUrl('https://x/web?debug=1', '', true)).toBe('https://x/web?debug=');
    expect([nextMode(''), nextMode('1'), nextMode('assets')]).toEqual(['1', 'assets', '']);
  });
});

describe('tech matcher', () => {
  const base: Signals = { url: 'https://shop.example/', html: '', scriptSrc: [], meta: {}, headers: {}, cookies: {}, js: {}, dom: {} };
  const techs: Record<string, Tech> = {
    jQuery: { cats: [59], scriptSrc: 'jquery[.-]([\\d.]*\\d)[^/]*\\.js\\;version:\\1', js: { 'jQuery.fn.jquery': '([\\d.]+)\\;version:\\1' } },
    WordPress: { cats: [1], meta: { generator: '^WordPress ?([\\d.]+)?\\;version:\\1' }, implies: ['PHP', 'MySQL\\;confidence:50'] },
    PHP: { cats: [27] },
    MySQL: { cats: [34] },
    Nginx: { cats: [22], headers: { server: 'nginx(?:/([\\d.]+))?\\;version:\\1' } },
    Shopify: { cats: [6], dom: { 'link[href*="cdn.shopify.com"]': { attributes: { href: 'cdn\\.shopify\\.com' } } }, excludes: 'WordPress' },
    Plugin: { cats: [87], requires: 'Shopify', html: 'never' },
  };

  it('parses pattern attributes and versions', () => {
    const p = parsePattern('nginx(?:/([\\d.]+))?\\;version:\\1\\;confidence:50');
    expect(p.confidence).toBe(50);
    expect(resolveVersion(p, 'nginx/1.25.3')).toBe('1.25.3');
    expect(resolveVersion(parsePattern('(beta)?\\;version:\\1?2.0b:2.0'), 'x')).toBe('2.0');
    expect(parsePattern('([').regex.test('anything')).toBe(false);
  });

  it('detects, implies, excludes and requires', () => {
    const found = analyze(
      {
        ...base,
        scriptSrc: ['https://cdn/jquery-3.7.1.min.js'],
        meta: { generator: ['WordPress 6.6'] },
        headers: { server: ['nginx/1.25.3'] },
      },
      techs,
    );
    const by = Object.fromEntries(found.map((d) => [d.name, d]));
    expect(by.jQuery.version).toBe('3.7.1');
    expect(by.WordPress.version).toBe('6.6');
    expect(by.PHP.confidence).toBe(100);
    expect(by.MySQL.confidence).toBe(50);
    expect(by.Nginx.version).toBe('1.25.3');
    expect(by.Plugin).toBeUndefined();

    const shop = analyze(
      { ...base, meta: { generator: ['WordPress'] }, dom: { Shopify: { 'link[href*="cdn.shopify.com"]': [{ text: '', attributes: { href: 'https://cdn.shopify.com/x.css' }, properties: {} }] } } },
      techs,
    );
    expect(shop.map((d) => d.name)).toContain('Shopify');
    expect(shop.map((d) => d.name)).not.toContain('WordPress');
  });
});

describe('stash text format', () => {
  it('round-trips OneTab export', () => {
    const text = 'https://a.com/ | A | pipe\nhttps://b.com/\n\n\nhttps://c.com/x | C\nnot a url';
    const groups = fromOneTabText(text, 1000);
    expect(groups.map((g) => g.tabs)).toEqual([
      [{ url: 'https://a.com/', title: 'A | pipe' }, { url: 'https://b.com/', title: 'https://b.com/' }],
      [{ url: 'https://c.com/x', title: 'C' }],
    ]);
    expect(fromOneTabText(toOneTabText(groups)).map((g) => g.tabs)).toEqual(groups.map((g) => g.tabs));
  });
});

describe('fake filler classifier', () => {
  it('uses type first, then hints', () => {
    expect(classify('email', 'whatever')).toBe('email');
    expect(classify('text', 'billing_first_name First name')).toBe('firstName');
    expect(classify('text', 'Company name')).toBe('company');
    expect(classify('text', 'Your name')).toBe('fullName');
    expect(classify('text', 'Card number')).toBe('creditCard');
    expect(classify('text', 'Postal code')).toBe('zip');
    expect(classify('text', 'confirm_password')).toBe('password');
    expect(classify('textarea', 'xyz', true)).toBe('paragraph');
    expect(classify('text', 'xyz')).toBe('words');
  });
});

describe('wordpress', () => {
  it('finds themes and plugins locally', () => {
    const { themes, plugins } = parseAssets(
      '<link href="https://site.com/blog/wp-content/themes/astra-child/style.css">' +
        '<script src="/wp-content/plugins/woocommerce/a.js"></script><script src="/wp-content/plugins/elementor/b.js">' +
        '<img src="https://site.com/wp-content/themes/astra/x.png">',
    );
    expect([...themes]).toEqual([
      ['astra-child', 'https://site.com/blog/wp-content/themes/astra-child/'],
      ['astra', 'https://site.com/wp-content/themes/astra/'],
    ]);
    expect(plugins).toEqual(['elementor', 'woocommerce']);
    expect(parseThemeHeader('/*\nTheme Name: Astra Child\n Template: astra\nVersion: 1.2\nAuthor: Me\n*/')).toEqual({
      name: 'Astra Child', version: '1.2', author: 'Me', uri: undefined, parent: 'astra',
    });
  });
});

import { searchUrl } from '../lib/image-search';
describe('image search', () => {
  it('builds engine URLs with an encoded image URL', () => {
    const img = 'https://cdn.x.com/a b.jpg?w=1&h=2';
    expect(searchUrl('lens', img)).toBe('https://lens.google.com/uploadbyurl?url=https%3A%2F%2Fcdn.x.com%2Fa%20b.jpg%3Fw%3D1%26h%3D2');
    expect(searchUrl('tineye', img)).toContain('tineye.com/search/?url=https%3A%2F%2F');
  });
});

import { plain, repairSettings, repairStash } from '../lib/storage';
describe('storage repair', () => {
  it('fixes arrays that were saved as objects', () => {
    const bad = [
      { id: 'a', created: 1, tabs: { 0: { url: 'https://x/', title: 'X' } } },
      { id: 'b', created: 2, tabs: [] },
    ] as any;
    expect(repairStash(bad)).toEqual([{ id: 'a', created: 1, tabs: [{ url: 'https://x/', title: 'X' }] }]);
    expect(repairSettings({ adblock: true, genericCosmetic: true, paused: {} as any })).toEqual({ adblock: true, genericCosmetic: true, paused: [] });
    expect(repairSettings({ paused: { 0: 'a.com' } as any }).paused).toEqual(['a.com']);
  });
  it('plain() turns proxied arrays into real arrays', () => {
    const p = new Proxy(['a'], {});
    expect(Array.isArray(plain({ paused: p }).paused)).toBe(true);
  });
});

import { matchCommands, matchesTab } from '../lib/omnibox';
describe('omnibox', () => {
  it('matches commands by prefix, and full commands with arguments', () => {
    expect(matchCommands('st').map(([c]) => c)).toEqual(['stash', 'stash tab', 'stash others', 'stashed']);
    expect(matchCommands('odoo as').map(([c]) => c)).toEqual(['odoo assets']);
    expect(matchCommands('').length).toBeGreaterThan(5);
    expect(matchCommands('laravel')).toEqual([]);
  });
  it('matches stashed tabs when every word is in title or url', () => {
    const t = { url: 'https://skynet.com/hire-laravel', title: 'Hire Laravel Developer' };
    expect(matchesTab('laravel hire', t)).toBe(true);
    expect(matchesTab('skynet dev', t)).toBe(true);
    expect(matchesTab('laravel vue', t)).toBe(false);
  });
});
