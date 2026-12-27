import { normalizeGenre } from './genres.js';

/**
 * Searches of a kind of their own are written "Prefix:value" ("Genere:Horror"), always with the colon: the prefix (any case, in every
 * language of the app, so that a recent search still works after a change of language) → the kind.
 */
const KINDS = new Map([
  ['genere', 'genre'],
  ['genre', 'genre'],
  ['classificazione', 'rating'],
  ['rating', 'rating'],
]);

/** { kind, text } of a "Prefix:value" search; null for a normal one (also a title with a colon: "Batman: Begins"). */
export function parseSearchPrefix(query) {
  const found = /^\s*([a-z]+)\s*:(.*)$/i.exec(String(query || ''));
  const kind = found && KINDS.get(found[1].toLowerCase());
  return kind ? { kind, text: found[2].trim() } : null;
}

/** The genres of several lists ([{ key, name }]: films, series) without duplicates, by name. */
export function uniteGenres(...lists) {
  const out = new Map();
  lists.forEach((list) => list.forEach((g) => !out.has(g.key) && out.set(g.key, { key: g.key, name: g.name })));
  return Array.from(out.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/** The genres a text names: the one with that name, otherwise those with a word that starts with it (while it is being typed: "fant"). */
export function matchGenres(genres, text) {
  const wanted = normalizeGenre(text);
  if (!wanted) return [];
  const exact = genres.filter((g) => g.key === wanted.key);
  return exact.length ? exact : genres.filter((g) => `-${g.key}`.includes(`-${wanted.key}`));
}

/** The age ratings of several lists ([{ age }]: films, series), once each, youngest first. */
export function uniteRatings(...lists) {
  const ages = new Set();
  lists.forEach((list) => list.forEach((r) => ages.add(r.age)));
  return Array.from(ages).sort((a, b) => a - b);
}

/**
 * The ages a text names: "14", "14+", "VM14" or the label of the rating (`label(age)`: "All ages"); otherwise those whose label starts
 * with it (while it is being typed: "1", "all").
 */
export function matchRatings(ages, text, label) {
  const wanted = String(text || '').trim().toLowerCase();
  if (!wanted) return [];
  const names = ages.map((age) => String(label(age)).toLowerCase());
  const number = /^(?:vm\s*)?(\d+)\+?$/.exec(wanted);
  const exact = ages.filter((age, i) => names[i] === wanted || (number && age === Number(number[1])));
  return exact.length ? exact : ages.filter((age, i) => names[i].indexOf(wanted) === 0);
}

/**
 * Reads the titles of a long list of keys a few at a time: `next(count)` resolves with the following `count` titles (fewer only at the
 * end). `get(key)` resolves with a title, or nothing when it is not there any more (it is skipped).
 */
export function createEntryReader(keys, get) {
  let at = 0;
  return {
    async next(count) {
      const out = [];
      while (out.length < count && at < keys.length) {
        const batch = keys.slice(at, at + count - out.length);
        at += batch.length;
        out.push(...(await Promise.all(batch.map((key) => get(key).catch(() => null)))).filter(Boolean));
      }
      return out;
    },
  };
}
