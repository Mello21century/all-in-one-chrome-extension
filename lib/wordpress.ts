import { browser } from 'wxt/browser';

// Local-only WordPress detection (the original sends your URLs to api2.themesinfo.com).
export type WpTheme = { slug: string; name?: string; version?: string; author?: string; uri?: string; parent?: string };
export type WpInfo = { themes: WpTheme[]; plugins: string[] };

const RE = /(https?:\/\/[^"'\s)]*?|\/)wp-content\/(themes|plugins)\/([a-z0-9._-]+)\//gi;

/** Theme/plugin slugs plus the base URL each theme was loaded from. */
export function parseAssets(text: string) {
  const themes = new Map<string, string>();
  const plugins = new Set<string>();
  for (const [, base, kind, slug] of text.matchAll(RE)) {
    if (kind.toLowerCase() === 'plugins') plugins.add(slug);
    else if (!themes.has(slug)) themes.set(slug, `${base}wp-content/themes/${slug}/`);
  }
  return { themes, plugins: [...plugins].sort() };
}

/** Reads the `Theme Name:` style header from a theme's style.css. */
export function parseThemeHeader(css: string): Omit<WpTheme, 'slug'> {
  const field = (k: string) => new RegExp(`^[\\s*]*${k}:\\s*(.+)$`, 'mi').exec(css.slice(0, 8192))?.[1].trim();
  return { name: field('Theme Name'), version: field('Version'), author: field('Author'), uri: field('Theme URI'), parent: field('Template') };
}

export async function collectWordPress(tabId: number): Promise<WpInfo | null> {
  const [r] = await browser.scripting.executeScript({
    target: { tabId },
    func: () => ({
      href: location.href,
      text: [
        ...[...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((s) => s.src),
        ...[...document.querySelectorAll<HTMLLinkElement>('link[href]')].map((l) => l.href),
        ...[...document.querySelectorAll<HTMLImageElement>('img[src]')].map((i) => i.src),
        document.documentElement.outerHTML.slice(0, 200_000),
      ].join('\n'),
    }),
  });
  const { href, text } = r.result as { href: string; text: string };
  const { themes, plugins } = parseAssets(text);
  if (!themes.size && !plugins.length) return null;
  const themeInfo = await Promise.all(
    [...themes].map(async ([slug, base]) => {
      try {
        const css = await (await fetch(new URL('style.css', new URL(base, href)))).text();
        return { slug, ...parseThemeHeader(css) };
      } catch {
        return { slug };
      }
    }),
  );
  return { themes: themeInfo, plugins };
}
