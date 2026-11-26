// Decides what kind of fake value a field wants, from its type and its name/id/label/placeholder/autocomplete text.
export type FieldKind =
  | 'email' | 'password' | 'firstName' | 'lastName' | 'fullName' | 'username' | 'phone' | 'company' | 'jobTitle'
  | 'street' | 'city' | 'state' | 'zip' | 'country' | 'url' | 'date' | 'time' | 'datetime' | 'month' | 'week'
  | 'number' | 'color' | 'range' | 'creditCard' | 'cvv' | 'search' | 'paragraph' | 'words';

const BY_TYPE: Record<string, FieldKind> = {
  email: 'email', password: 'password', tel: 'phone', url: 'url', date: 'date', time: 'time',
  'datetime-local': 'datetime', month: 'month', week: 'week', number: 'number', color: 'color', range: 'range', search: 'search',
};

// Order matters: first match wins.
const BY_HINT: [RegExp, FieldKind][] = [
  [/e-?mail/, 'email'],
  [/pass(word)?|pwd/, 'password'],
  [/user.?name|login|nick/, 'username'],
  [/first.?name|given.?name|fname|forename/, 'firstName'],
  [/last.?name|family.?name|surname|lname/, 'lastName'],
  [/company|organi[sz]ation|business/, 'company'],
  [/full.?name|^name$|your.?name|contact.?name|\bname\b/, 'fullName'],
  [/phone|mobile|tel\b|cell/, 'phone'],
  [/job|title|position|role/, 'jobTitle'],
  [/card.?num|cc.?num|credit/, 'creditCard'],
  [/cvv|cvc|security.?code/, 'cvv'],
  [/zip|postal|post.?code/, 'zip'],
  [/street|address|addr/, 'street'],
  [/city|town/, 'city'],
  [/state|province|region|county/, 'state'],
  [/country/, 'country'],
  [/web.?site|homepage|url/, 'url'],
  [/birth|dob|date/, 'date'],
  [/age|qty|quantity|amount|count|number|price/, 'number'],
  [/message|comment|description|bio|about|notes?\b/, 'paragraph'],
];

export function classify(type: string, hint: string, isTextarea = false): FieldKind {
  if (BY_TYPE[type]) return BY_TYPE[type];
  const h = hint.toLowerCase();
  for (const [re, kind] of BY_HINT) if (re.test(h)) return kind;
  return isTextarea ? 'paragraph' : 'words';
}
