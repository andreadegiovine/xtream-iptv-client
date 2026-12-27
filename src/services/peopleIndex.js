import { dbPut, dbPutMany, dbClear, dbGetAllKeys, requestToPromise } from '../core/idb.js';
import { makeSearchKey } from './titleNormalizer.js';
import { createPacer } from './pacer.js';
import { DETAILS_AT_ONCE } from './backgroundLimits.js';
import { knownDetails } from './detailsKnown.js';

/**
 * The people the provider names in the details of its titles (`info.cast` / `info.actors`, `info.director`): the person page without TMDB.
 * One record per title in the `people` store of the provider database, indexed by role and folded name ('cast:will smith'), so a name
 * finds its titles at once. Filled by the genre worker (phase "people": every film and series asked once, at an adaptive pace; the genre
 * search writes them too), and by the title page for what it opens. Names are free text: the same spelling is the same person.
 */
export const PEOPLE_STORE = 'people';
const ROLES = ['cast', 'director'];

/** "Will Smith, Martin Lawrence;  Téa Leoni" → ['Will Smith', 'Martin Lawrence', 'Téa Leoni'] (at most 30). */
export function splitNames(text) {
  const out = [];
  String(text || '')
    .split(/[,;/|]/)
    .map((name) => name.trim())
    .filter((name) => name.length > 1)
    .forEach((name) => {
      if (out.indexOf(name) < 0) out.push(name);
    });
  return out.slice(0, 30);
}

/** The names of a provider's details: { cast: [...], director: [...] }. */
export function peopleFromInfo(info) {
  const src = info || {};
  return { cast: splitNames(src.cast || src.actors), director: splitNames(src.director) };
}

export const nameKey = (role, name) => `${role}:${makeSearchKey(name)}`;

/** The record of what the details of `entry` name (empty names when nothing: it is not asked again). */
export function peopleRecord(entry, info) {
  const people = peopleFromInfo(info);
  const names = [];
  ROLES.forEach((role) => people[role].forEach((name) => {
    const key = nameKey(role, name);
    if (key !== `${role}:` && names.indexOf(key) < 0) names.push(key);
  }));
  return { key: entry.key, type: entry.type, added: entry.added || 0, names };
}

/** Saves what the details of `entry` name (an empty record when nothing: it is not asked again). */
export function writePeople(db, entry, info) {
  return dbPut(db, PEOPLE_STORE, peopleRecord(entry, info));
}

/** Saves many people records (peopleRecord) in one transaction. */
export function writePeopleRecords(db, records) {
  return records.length ? dbPutMany(db, PEOPLE_STORE, records) : Promise.resolve();
}

/**
 * The films or series of `type` to ask, newest first, in one pass over the catalog (light rows: what the searches need), leaving out the
 * keys of `skip` (a Set). The searches used to read the catalog again from its start, and every saved key, for each batch of 60 titles:
 * on a large catalog millions of reads in the worker.
 */
export function entriesToAsk(db, type, skip, keep = () => true) {
  return new Promise((resolve, reject) => {
    const out = [];
    const tx = db.transaction('entries', 'readonly');
    const request = tx.objectStore('entries').index('byTypeAdded').openCursor(IDBKeyRange.bound([type, 0], [type, Number.MAX_SAFE_INTEGER]), 'prev');
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const e = cursor.value;
      if (!skip.has(e.key) && keep(e)) out.push({ key: e.key, type: e.type, defaultId: e.defaultId, added: e.added, tmdbId: e.tmdbId || null, name: e.name });
      cursor.continue();
    };
    tx.onerror = () => reject(tx.error);
    tx.oncomplete = () => resolve(out);
  });
}

/** One element of each list in turn, until all are used: films and series are asked alike, none waits for the end of the others. */
export function alternate(lists) {
  const out = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i += 1) lists.forEach((list) => i < list.length && out.push(list[i]));
  return out;
}

/** The titles naming `name` in `role` ('cast' | 'director'): [{ key, type, added }]. */
export async function titlesByName(db, role, name) {
  if (!db.objectStoreNames.contains(PEOPLE_STORE)) return [];
  const rows = await requestToPromise(db.transaction(PEOPLE_STORE, 'readonly').objectStore(PEOPLE_STORE).index('byName').getAll(nameKey(role, name)));
  return rows.map((row) => ({ key: row.key, type: row.type, added: row.added }));
}

const NAMES_TTL_MS = 10 * 60 * 1000;
const namesCache = new WeakMap(); // db → { readAt, promise: ['cast:will smith', …] }: the distinct names, read once in a while

/** Every distinct name of the store ('cast:will smith', 'director:…'), one pass over the index keys. */
function allNames(db, now = Date.now()) {
  const hit = namesCache.get(db);
  if (hit && now - hit.readAt < NAMES_TTL_MS) return hit.promise;
  const promise = new Promise((resolve, reject) => {
    const out = [];
    const tx = db.transaction(PEOPLE_STORE, 'readonly');
    const request = tx.objectStore(PEOPLE_STORE).index('byName').openKeyCursor(null, 'nextunique');
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      out.push(String(cursor.key));
      cursor.continue();
    };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
  });
  namesCache.set(db, { readAt: now, promise });
  promise.catch(() => namesCache.delete(db));
  return promise;
}

/** "will smith" → "Will Smith" (the store keeps the folded spelling only). */
export const displayName = (folded) => String(folded || '').replace(/(^|\s)(\S)/g, (m, space, letter) => space + letter.toUpperCase());

/** True when every word of the query starts a word of the name ("smi" and "will sm" find "will smith"). */
export function nameMatches(folded, query) {
  const words = ` ${folded}`;
  return makeSearchKey(query).split(' ').filter(Boolean).every((w) => words.indexOf(` ${w}`) >= 0);
}

/**
 * The people the provider names whose name matches `query` (the search page without TMDB): [{ name, roles: ['cast', 'director'] }],
 * shorter names first (the closest match), at most `limit`.
 */
export async function peopleMatching(db, query, limit = 30) {
  if (!db.objectStoreNames.contains(PEOPLE_STORE) || makeSearchKey(query).length < 2) return [];
  const found = new Map(); // folded name → roles
  (await allNames(db)).forEach((key) => {
    const cut = key.indexOf(':');
    const role = key.slice(0, cut);
    const folded = key.slice(cut + 1);
    if (!folded || !nameMatches(folded, query)) return;
    if (!found.has(folded)) found.set(folded, []);
    found.get(folded).push(role);
  });
  return Array.from(found.keys())
    .sort((a, b) => a.length - b.length || (a < b ? -1 : 1))
    .slice(0, limit)
    .map((folded) => ({ name: displayName(folded), roles: found.get(folded) }));
}

/** How many titles were asked (the Settings row). */
export const countPeople = (db) => dbGetAllKeys(db, PEOPLE_STORE).then((keys) => keys.length);
export const removePeople = (db) => dbClear(db, PEOPLE_STORE);

const BATCH = 60;
const MAX_FAILURES = 8;
/**
 * Asks the provider the details of every film and series not asked yet and saves the people they name. Same pace as the genre search
 * (pacer.js); after MAX_FAILURES failures in a row it stops (the next run goes on). Resolves with how many titles were asked.
 */
export async function runPeopleBackfill({ db, xtream, signal = null, gate = () => Promise.resolve(), emit = () => {}, limit = 3000, pace = createPacer({ max: DETAILS_AT_ONCE, start: 2 }), concurrency = DETAILS_AT_ONCE }) {
  let total = 0;
  let failures = 0;
  let stopped = false;
  const aborted = () => Boolean(signal && signal.aborted);
  const asked = new Set(await dbGetAllKeys(db, PEOPLE_STORE));
  const list = alternate([await entriesToAsk(db, 'movie', asked), await entriesToAsk(db, 'series', asked)]);
  for (let start = 0; start < list.length && total < limit && !stopped && !aborted(); start += BATCH) {
    await gate();
    const batch = list.slice(start, start + BATCH);
    const records = [];
    let next = 0;
    const worker = async () => {
      while (next < batch.length && total < limit && !stopped && !aborted()) {
        const entry = batch[next];
        next += 1;
        await gate();
        // Details the title details' run read already: their people, no request.
        const known = await knownDetails(db, entry);
        if (known) {
          records.push(peopleRecord(entry, known));
          total += 1;
          continue;
        }
        try {
          const raw = await pace.run(() => (entry.type === 'series' ? xtream.getSeriesInfo(entry.defaultId) : xtream.getVodInfo(entry.defaultId)));
          failures = 0;
          records.push(peopleRecord(entry, raw && raw.info));
          total += 1;
        } catch (err) {
          failures += 1;
          if (failures >= MAX_FAILURES && !stopped) {
            stopped = true;
            emit({ event: 'info', level: 'warn', message: `People: the provider failed ${failures} times in a row (${(err && err.message) || err}), the search goes on at the next run` });
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, batch.length) }, worker));
    await writePeopleRecords(db, records); // the batch in one transaction
    emit({ event: 'progress', done: total });
  }
  return total;
}

