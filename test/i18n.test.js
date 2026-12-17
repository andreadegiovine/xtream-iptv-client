import en from '../src/i18n/locales/en-US.json';
import it from '../src/i18n/locales/it-IT.json';
import { createI18n, detectLocale } from '../src/i18n/index.js';

describe('i18n', () => {
  test('both locales define exactly the same keys', () => {
    expect(Object.keys(it).sort()).toEqual(Object.keys(en).sort());
  });

  test('every error code has a message', () => {
    ['AUTH_FAILED', 'NETWORK', 'TIMEOUT', 'UNKNOWN', 'ACCOUNT_EXPIRED'].forEach((code) => {
      expect(en[`error.${code}`]).toBeTruthy();
      expect(it[`error.${code}`]).toBeTruthy();
    });
  });

  test('plurals and interpolation', () => {
    const i18n = createI18n({ locales: { 'en-US': en, 'it-IT': it } });
    expect(i18n.t('detail.seasons', { count: 1 })).toBe('1 season');
    expect(i18n.t('detail.seasons', { count: 3 })).toBe('3 seasons');
    i18n.setLocale('it-IT');
    expect(i18n.t('detail.episodes', { count: 1 })).toBe('1 episodio');
    expect(i18n.t('detail.episodes', { count: 12 })).toBe('12 episodi');
  });

  test('falls back to en-US and then to the key', () => {
    const i18n = createI18n({ locales: { 'en-US': { a: 'A' }, 'it-IT': {} }, locale: 'it-IT' });
    expect(i18n.t('a')).toBe('A');
    expect(i18n.t('missing.key')).toBe('missing.key');
  });

  test('notifies listeners and detects the TV language', () => {
    const i18n = createI18n({ locales: { 'en-US': en, 'it-IT': it } });
    const seen = [];
    i18n.onChange((l) => seen.push(l));
    i18n.setLocale('it-IT');
    i18n.setLocale('it-IT');
    expect(seen).toEqual(['it-IT']);
    expect(detectLocale('it')).toBe('it-IT');
    expect(detectLocale('de-DE')).toBe('en-US');
  });
});

describe('languages read when chosen', () => {
  const { useLocale } = require('../src/i18n/index.js');
  const make = () => createI18n({ locales: { 'en-US': { hello: 'Hello' } } });

  test('a language not here yet is read, then used; English needs nothing', async () => {
    const target = make();
    const loaders = { 'it-IT': jest.fn(async () => ({ default: { hello: 'Ciao' } })) };
    expect(await useLocale('it-IT', target, loaders)).toBe('it-IT');
    expect(target.t('hello')).toBe('Ciao');
    expect(await useLocale('it-IT', target, loaders)).toBe('it-IT');
    expect(loaders['it-IT']).toHaveBeenCalledTimes(1); // read once
    expect(await useLocale('en-US', target, loaders)).toBe('en-US');
    expect(target.t('hello')).toBe('Hello');
  });

  test('an unknown language is English; a file that cannot be read leaves the language as it was', async () => {
    const target = make();
    expect(await useLocale('xx-XX', target, {})).toBe('en-US');
    expect(await useLocale('it-IT', target, { 'it-IT': () => Promise.reject(new Error('chunk')) })).toBe('en-US');
  });

  test('the Italian strings of the app are read from their own file', async () => {
    const target = make();
    expect(await useLocale('it-IT', target)).toBe('it-IT');
    expect(target.has('it-IT')).toBe(true);
  });
});
