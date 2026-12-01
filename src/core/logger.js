import { IS_DEV } from './env.js';

const MAX_ENTRIES = 500;
const buffer = [];
const listeners = new Set();

const MASKS = [
  [/(\/(?:movie|series|live|timeshift)\/)([^/\s?#]+)\/([^/\s?#]+)\//g, '$1***/***/'],
  // Live streams of M3U playlists without "/live/": http://host:port/<user>/<pass>/<id>[.ext]
  [/(\bhttps?:\/\/[^/\s?#]+\/)([^/\s?#]+)\/([^/\s?#]+)\/(\d+(?:\.[A-Za-z0-9]{2,5})?)(?=$|[\s?#"',)])/g, '$1***/***/$4'],
  [/([?&](?:username|password|user|pass|pwd|token|auth|key|api_key|apikey|access_token|sig|signature)(?:=|%3D))[^&\s#"']*/gi, '$1***'],
  // Address tokens: a long segment of letters and digits (not a picture's file name).
  [/(\/)(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{24,}(?=\/|$|[\s?#"',)])/g, '$1***'],
];

// The usernames and passwords of the providers configured (registerSecret): masked wherever they appear, whatever the address looks like.
const secrets = new Set();
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let secretPattern = null;

/** A credential to keep out of the logs (too short ones are not: they would mask ordinary words). */
export function registerSecret(value) {
  const text = String(value || '');
  if (text.length < 4 || secrets.has(text)) return;
  secrets.add(text);
  const forms = [];
  secrets.forEach((s) => {
    forms.push(escapeRegExp(s));
    const encoded = encodeURIComponent(s);
    if (encoded !== s) forms.push(escapeRegExp(encoded));
  });
  forms.sort((a, b) => b.length - a.length);
  secretPattern = new RegExp(forms.join('|'), 'g');
}

/** Credentials appear inside stream URLs and API queries: never let them reach logs. */
export function maskSecrets(text) {
  const out = MASKS.reduce((acc, [pattern, replacement]) => acc.replace(pattern, replacement), String(text));
  return secretPattern ? out.replace(secretPattern, '***') : out;
}

function stringify(value) {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function push(level, args) {
  const message = maskSecrets(args.map(stringify).join(' '));
  const entry = { ts: Date.now(), level, message };
  buffer.push(entry);
  if (buffer.length > MAX_ENTRIES) buffer.shift();
  listeners.forEach((fn) => fn(entry));
  if (IS_DEV && typeof console !== 'undefined') {
    (console[level] || console.log)(message);
  }
}

export const log = {
  debug: (...args) => push('debug', args),
  info: (...args) => push('info', args),
  warn: (...args) => push('warn', args),
  error: (...args) => push('error', args),
  entries: () => buffer.slice(),
  clear: () => {
    buffer.length = 0;
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
