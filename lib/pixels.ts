// Meta / TikTok / Snapchat pixel request parsing + validation. Pure: no browser APIs.

export type Platform = 'meta' | 'tiktok' | 'snap';
export type PixelEvent = {
  platform: Platform;
  pixelId: string;
  event: string;
  params: Record<string, string>;
  time: number;
  requestId?: string;
  status?: 'sent' | 'blocked' | 'failed';
  error?: string;
};
export type Issue = { level: 'error' | 'warn' | 'info'; text: string };

/** Request URL patterns the background listens to (nothing else wakes it). */
export const PIXEL_URLS = [
  '*://*.facebook.com/tr*',
  '*://*.facebook.com/tr/*',
  '*://analytics.tiktok.com/api/v2/pixel*',
  '*://tr.snapchat.com/p*',
  '*://tr-shadow.snapchat.com/p*',
];

export const NAMES: Record<Platform, string> = { meta: 'Meta Pixel', tiktok: 'TikTok Pixel', snap: 'Snap Pixel' };

/**
 * Turns one captured request into pixel events.
 * `body` is the decoded request body: form fields, or raw text (TikTok sends JSON).
 */
export function parsePixelRequest(url: string, body: Record<string, string[]> | string | undefined, time = Date.now()): PixelEvent[] {
  const u = new URL(url);
  const fields: Record<string, string> = Object.fromEntries(u.searchParams);
  if (body && typeof body === 'object') for (const [k, v] of Object.entries(body)) fields[k] = v[0];
  // sendBeacon/fetch bodies arrive raw: form-encoded for Meta/Snap, JSON for TikTok
  if (typeof body === 'string' && u.hostname !== 'analytics.tiktok.com') Object.assign(fields, Object.fromEntries(new URLSearchParams(body)));

  if (u.hostname.endsWith('facebook.com') && /^\/tr\/?$/.test(u.pathname)) {
    if (!fields.id || !fields.ev) return [];
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields)) {
      const m = /^cd\[(.+)\]$/.exec(k);
      if (m) params[m[1]] = v;
    }
    if (fields.eid) params.event_id = fields.eid;
    return [{ platform: 'meta', pixelId: fields.id, event: fields.ev, params, time }];
  }

  if (u.hostname === 'analytics.tiktok.com') {
    let json: any;
    try {
      json = JSON.parse(typeof body === 'string' ? body : '{}');
    } catch {
      return [];
    }
    return (Array.isArray(json.batch) ? json.batch : [json])
      .filter((e: any) => e?.event)
      .map((e: any) => ({
        platform: 'tiktok' as const,
        pixelId: String(e.context?.pixel?.code ?? e.pixel_code ?? ''),
        event: String(e.event),
        params: flatten({ ...(e.properties ?? {}), ...(e.event_id && { event_id: e.event_id }) }),
        time,
      }));
  }

  if (u.hostname.endsWith('snapchat.com')) {
    if (!fields.pid || !fields.ev) return [];
    const skip = new Set(['pid', 'ev', 'v', 'ts', 'pl', 'rf', 'u_c1', 'u_scsid', 'u_sclid', 'bt', 'bv', 'm_sl', 'm_rd', 'm_pi', 'm_pl', 'm_ic', 'if', 'ifr', 'dl', 'sc']);
    const params = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !skip.has(k) && !k.startsWith('u_hem') && v !== ''));
    return [{ platform: 'snap', pixelId: fields.pid, event: fields.ev, params, time }];
  }
  return [];
}

function flatten(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object') Object.assign(out, flatten(v as Record<string, unknown>, `${prefix}${k}.`));
    else if (v != null) out[prefix + k] = String(v);
  }
  return out;
}

// Standard events per platform (anything else is reported as a custom event).
const STANDARD: Record<Platform, string[]> = {
  meta: ['PageView', 'ViewContent', 'Search', 'AddToCart', 'AddToWishlist', 'InitiateCheckout', 'AddPaymentInfo', 'Purchase', 'Lead', 'CompleteRegistration', 'Contact', 'CustomizeProduct', 'Donate', 'FindLocation', 'Schedule', 'StartTrial', 'SubmitApplication', 'Subscribe', 'Microdata', 'SubscribedButtonClick'],
  tiktok: ['Pageview', 'PageView', 'ViewContent', 'ClickButton', 'Search', 'AddToWishlist', 'AddToCart', 'InitiateCheckout', 'AddPaymentInfo', 'CompletePayment', 'PlaceAnOrder', 'Contact', 'Download', 'SubmitForm', 'CompleteRegistration', 'Subscribe', 'Purchase', 'Lead', 'ApplicationApproval', 'FindLocation', 'Schedule', 'StartTrial', 'CustomizeProduct'],
  snap: ['PAGE_VIEW', 'VIEW_CONTENT', 'ADD_CART', 'ADD_TO_WISHLIST', 'START_CHECKOUT', 'ADD_BILLING', 'PURCHASE', 'SIGN_UP', 'SEARCH', 'SAVE', 'SUBSCRIBE', 'START_TRIAL', 'LIST_VIEW', 'LOGIN', 'INVITE', 'SHARE', 'RESERVE', 'ACHIEVEMENT_UNLOCKED', 'AD_CLICK', 'AD_VIEW', 'COMPLETE_TUTORIAL', 'LEVEL_COMPLETE', 'CUSTOM_EVENT_1', 'CUSTOM_EVENT_2', 'CUSTOM_EVENT_3', 'CUSTOM_EVENT_4', 'CUSTOM_EVENT_5', 'RATE', 'APP_OPEN', 'APP_INSTALL'],
};
const PAGE_VIEW: Record<Platform, string[]> = { meta: ['PageView'], tiktok: ['Pageview', 'PageView'], snap: ['PAGE_VIEW'] };
// Events that need value + currency to be usable for ROAS / optimisation.
const NEEDS_VALUE: Record<Platform, string[]> = {
  meta: ['Purchase'],
  tiktok: ['CompletePayment', 'PlaceAnOrder', 'Purchase'],
  snap: ['PURCHASE'],
};
const RECOMMEND_VALUE: Record<Platform, string[]> = {
  meta: ['AddToCart', 'InitiateCheckout', 'AddPaymentInfo', 'ViewContent'],
  tiktok: ['AddToCart', 'InitiateCheckout', 'AddPaymentInfo', 'ViewContent'],
  snap: ['ADD_CART', 'START_CHECKOUT', 'VIEW_CONTENT'],
};
const VALUE_KEY: Record<Platform, string[]> = { meta: ['value'], tiktok: ['value'], snap: ['price', 'value'] };
const ID_FORMAT: Record<Platform, [RegExp, string]> = {
  meta: [/^\d{15,16}$/, '15–16 digits'],
  tiktok: [/^[A-Z0-9]{20}$/, '20 uppercase letters/digits'],
  snap: [/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'a UUID'],
};

/** Issues for one pixel ID, given every event it sent on this page (oldest first). */
export function validate(platform: Platform, pixelId: string, events: PixelEvent[]): Issue[] {
  const issues: Issue[] = [];
  const [idRe, idDesc] = ID_FORMAT[platform];
  if (!idRe.test(pixelId)) issues.push({ level: 'error', text: `Pixel ID "${pixelId}" is not ${idDesc}` });

  const blocked = events.filter((e) => e.status === 'blocked').length;
  const failed = events.filter((e) => e.status === 'failed').length;
  if (blocked) issues.push({ level: 'error', text: `${blocked} request(s) blocked in the browser (ad blocker?)` });
  if (failed) issues.push({ level: 'error', text: `${failed} request(s) failed` });

  if (!events.some((e) => PAGE_VIEW[platform].includes(e.event))) {
    issues.push({ level: 'warn', text: `No ${PAGE_VIEW[platform][0]} event fired` });
  }

  const seen = new Set<string>();
  events.forEach((e, i) => {
    const valueKey = VALUE_KEY[platform].find((k) => e.params[k] !== undefined);
    const value = valueKey ? e.params[valueKey] : undefined;
    const currency = e.params.currency;
    const label = `${e.event}`;
    if (NEEDS_VALUE[platform].includes(e.event)) {
      if (value === undefined) issues.push({ level: 'error', text: `${label}: missing ${VALUE_KEY[platform][0]}` });
      if (!currency) issues.push({ level: 'error', text: `${label}: missing currency` });
    } else if (RECOMMEND_VALUE[platform].includes(e.event) && (value === undefined || !currency) && !seen.has(`rec:${label}`)) {
      seen.add(`rec:${label}`);
      issues.push({ level: 'info', text: `${label}: value + currency recommended` });
    }
    if (value !== undefined && (value.trim() === '' || !Number.isFinite(Number(value)))) {
      issues.push({ level: 'error', text: `${label}: value "${value}" is not a number` });
    }
    if (currency && !/^[A-Z]{3}$/.test(currency)) issues.push({ level: 'error', text: `${label}: currency "${currency}" is not a 3-letter ISO code` });
    if (!STANDARD[platform].includes(e.event) && !seen.has(`custom:${label}`)) {
      seen.add(`custom:${label}`);
      issues.push({ level: 'info', text: `${label}: custom (non-standard) event` });
    }
    const prev = events[i - 1];
    if (prev && prev.event === e.event && e.time - prev.time < 1000 && JSON.stringify(prev.params) === JSON.stringify(e.params)) {
      issues.push({ level: 'warn', text: `${label}: fired twice within 1 s (duplicate base code or double trigger?)` });
    }
  });
  return issues;
}

/** Groups events into platform → pixel id → events. */
export function groupPixels(events: PixelEvent[]) {
  const out = new Map<string, { platform: Platform; pixelId: string; events: PixelEvent[] }>();
  for (const e of events) {
    const key = `${e.platform}:${e.pixelId}`;
    if (!out.has(key)) out.set(key, { platform: e.platform, pixelId: e.pixelId, events: [] });
    out.get(key)!.events.push(e);
  }
  return [...out.values()];
}
