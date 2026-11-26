import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { faker } from '@faker-js/faker/locale/en';
import { classify, type FieldKind } from '../lib/fill-classify';
import type { FillMode } from '../lib/actions';

const SKIP = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file']);
const pad = (n: number) => String(n).padStart(2, '0');

function hintOf(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  const labels = [...(el.labels ?? [])].map((l) => l.textContent).join(' ');
  return [el.name, el.id, el.getAttribute('placeholder'), el.autocomplete, el.getAttribute('aria-label'), labels].filter(Boolean).join(' ');
}

function numberIn(el: HTMLInputElement) {
  const min = el.min !== '' ? Number(el.min) : 1;
  const max = el.max !== '' ? Number(el.max) : Math.max(min + 99, min);
  const step = Number(el.step) > 0 ? Number(el.step) : 1;
  return String(min + Math.floor(Math.random() * (Math.floor((max - min) / step) + 1)) * step);
}

function valueFor(kind: FieldKind, el: HTMLInputElement | HTMLTextAreaElement, password: string): string {
  const d = faker.date.past({ years: 30 });
  switch (kind) {
    case 'email': return faker.internet.email();
    case 'password': return password;
    case 'firstName': return faker.person.firstName();
    case 'lastName': return faker.person.lastName();
    case 'fullName': return faker.person.fullName();
    case 'username': return faker.internet.username();
    case 'phone': return faker.phone.number();
    case 'company': return faker.company.name();
    case 'jobTitle': return faker.person.jobTitle();
    case 'street': return faker.location.streetAddress();
    case 'city': return faker.location.city();
    case 'state': return faker.location.state();
    case 'zip': return faker.location.zipCode();
    case 'country': return faker.location.country();
    case 'url': return faker.internet.url();
    case 'creditCard': return faker.finance.creditCardNumber();
    case 'cvv': return faker.finance.creditCardCVV();
    case 'date': return d.toISOString().slice(0, 10);
    case 'time': return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    case 'datetime': return d.toISOString().slice(0, 16);
    case 'month': return d.toISOString().slice(0, 7);
    case 'week': return `${d.getFullYear()}-W${pad(1 + Math.floor(Math.random() * 52))}`;
    case 'number': case 'range': return el instanceof HTMLInputElement ? numberIn(el) : String(faker.number.int(100));
    case 'color': return faker.color.rgb();
    case 'paragraph': return faker.lorem.paragraph();
    case 'search': case 'words': return faker.lorem.words(3);
  }
}

/** Sets the value the way a user would, so React/Vue/Livewire listeners see it. */
function setValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = Object.getPrototypeOf(el);
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function setChecked(el: HTMLInputElement, checked: boolean) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.set?.call(el, checked);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

export default defineUnlistedScript(() => {
  const mode: FillMode = (self as any).__aioFillMode ?? 'all';
  if (mode !== 'all' && !document.hasFocus()) return; // only the focused frame fills "this form/input"
  const active = document.activeElement as HTMLElement | null;
  const scope: ParentNode = mode === 'form' ? (active?.closest('form') ?? document) : document;
  const fields = (mode === 'input' ? [active] : [...scope.querySelectorAll('input, textarea, select')]).filter(
    (el): el is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
      (el instanceof HTMLInputElement && !SKIP.has(el.type)) || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement,
  );

  const password = faker.internet.password({ length: 14 }) + '1a!'; // same value for password + confirm
  const radios = new Map<string, HTMLInputElement[]>();
  for (const el of fields) {
    if (el.disabled || ('readOnly' in el && el.readOnly)) continue;
    if (el instanceof HTMLSelectElement) {
      const opts = [...el.options].filter((o) => !o.disabled && o.value !== '');
      if (opts.length) setValue(el, faker.helpers.arrayElement(opts).value);
      continue;
    }
    if (el instanceof HTMLInputElement && el.type === 'checkbox') {
      setChecked(el, Math.random() < 0.5);
      continue;
    }
    if (el instanceof HTMLInputElement && el.type === 'radio') {
      radios.set(el.name, [...(radios.get(el.name) ?? []), el]);
      continue;
    }
    let v = valueFor(classify(el instanceof HTMLInputElement ? el.type : 'textarea', hintOf(el), el instanceof HTMLTextAreaElement), el, password);
    if (el.maxLength > 0) v = v.slice(0, el.maxLength);
    setValue(el, v);
  }
  for (const group of radios.values()) setChecked(faker.helpers.arrayElement(group), true);
});
