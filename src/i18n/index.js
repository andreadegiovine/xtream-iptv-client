import en from './locales/en-US.json';
import { ifMissing } from '../core/values.js';

export const DEFAULT_LOCALE = 'en-US';
export const SUPPORTED_LOCALES = ['en-US', 'it-IT'];

export function detectLocale(language) {
  return String(ifMissing(language, '')).toLowerCase().startsWith('it') ? 'it-IT' : 'en-US';
}

export function createI18n({ locales: given, fallback = DEFAULT_LOCALE, locale = fallback } = {}) {
  const locales = { ...given };
  let current = locales[locale] ? locale : fallback;
  const listeners = new Set();

  const lookup = (key, loc) => (locales[loc] ? locales[loc][key] : undefined);
  const format = (text, params) =>
    text.replace(/\{(\w+)\}/g, (match, name) =>
      params && params[name] !== undefined ? String(params[name]) : match,
    );

  function resolve(key, loc, params) {
    if (params && typeof params.count === 'number') {
      const rule = new Intl.PluralRules(loc).select(params.count);
      const own = lookup(`${key}_${rule}`, loc);
      const plural = own !== undefined && own !== null ? own : lookup(`${key}_other`, loc);
      if (plural !== undefined) return plural;
    }
    return lookup(key, loc);
  }

  return {
    t(key, params) {
      const own = resolve(key, current, params);
      const text = own !== undefined && own !== null ? own : ifMissing(resolve(key, fallback, params), key);
      return format(text, params);
    },
    getLocale: () => current,
    /** Whether the strings of `loc` are here. */
    has: (loc) => Boolean(locales[loc]),
    /** Adds the strings of a language (read later than the app's code: see useLocale). */
    register(loc, table) {
      locales[loc] = table;
    },
    setLocale(next) {
      const target = locales[next] ? next : fallback;
      if (target === current) return;
      current = target;
      listeners.forEach((fn) => fn(current));
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

// Only English (the fallback) comes with the app's code; the other languages are files of their own, read when chosen.
const LOADERS = {
  'it-IT': () => import(/* webpackChunkName: "locale-it" */ './locales/it-IT.json'),
};

export const i18n = createI18n({ locales: { 'en-US': en } });

/**
 * Switches the app to `name` (an unknown one: English), its strings read first when they are not here yet. Resolves with the language
 * in use (the one before when its file cannot be read).
 */
export function useLocale(name, target = i18n, loaders = LOADERS) {
  const wanted = SUPPORTED_LOCALES.indexOf(name) >= 0 ? name : DEFAULT_LOCALE;
  if (target.has(wanted) || !loaders[wanted]) {
    target.setLocale(wanted);
    return Promise.resolve(target.getLocale());
  }
  return loaders[wanted]()
    .then((m) => {
      target.register(wanted, m.default || m);
      target.setLocale(wanted);
      return target.getLocale();
    })
    .catch(() => target.getLocale());
}
export const t = (key, params) => i18n.t(key, params);
