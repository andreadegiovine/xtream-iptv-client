import { getEntry } from './catalogQuery.js';

const TYPES = ['movie', 'series'];

/** Merges recommendation lists: a title recommended by several seeds ranks higher, popularity breaks ties. */
export function rankCandidates(lists) {
  const scores = new Map();
  for (const { type, items } of lists) {
    for (const item of items) {
      const key = `${type}:${item.id}`;
      const current = scores.get(key) || { type, id: item.id, score: 0, popularity: 0 };
      current.score += 1;
      current.popularity = Math.max(current.popularity, item.popularity || 0);
      scores.set(key, current);
    }
  }
  return Array.from(scores.values()).sort((a, b) => b.score - a.score || b.popularity - a.popularity);
}

export const SUGGESTION_SOURCES = ['tmdb', 'trakt'];

/**
 * "Suggestions": recommendations for what was watched recently (trending as the fallback), kept only when
 * the provider catalog has the title (same tmdb id) and it has not been watched yet.
 * The source is a setting (`getSource()` → 'tmdb' | 'trakt'); when the chosen one is not usable the other is tried.
 */
export function createSuggestionsService({ active, watch, tmdb, trakt = null, getSource = async () => 'tmdb', seedCount = 6, retryDelays = [2500, 5000] }) {
  /**
   * A request to TMDB / Trakt asked again when it fails (up to three times, 2.5 s then 5 s apart); still failing: an empty list (the
   * other sources and seeds still count).
   */
  async function retrying(ask) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await ask();
      } catch {
        if (attempt >= retryDelays.length) return [];
        await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt]));
      }
    }
  }

  async function inCatalog(db, candidates, exclude, limit) {
    const out = [];
    for (const candidate of candidates) {
      if (out.length >= limit) break;
      const key = `${candidate.type}:t${candidate.id}`;
      if (exclude.has(key)) continue;
      const entry = await getEntry(db, key);
      if (entry) out.push(entry);
    }
    return out;
  }

  /** Source to use: the preferred one if usable (Trakt for personal picks also needs a login), otherwise the other, otherwise null. */
  async function resolveSource({ needsLogin }) {
    const preferred = await getSource();
    const usable = {
      tmdb: Boolean(tmdb.enabled),
      trakt: Boolean(trakt && trakt.enabled && (!needsLogin || (await trakt.isConnected()))),
    };
    if (usable[preferred]) return preferred;
    const other = preferred === 'tmdb' ? 'trakt' : 'tmdb';
    return usable[other] ? other : null;
  }

  return {
    get enabled() {
      return Boolean(tmdb.enabled || (trakt && trakt.enabled));
    },
    resolveSource,
    async build({ limit = 36 } = {}) {
      const source = await resolveSource({ needsLogin: true });
      if (!source) return { entries: [], source: 'disabled' };
      const current = await active.get();
      if (!current) return { entries: [], source: 'none' };
      const seeds = await watch.seeds(seedCount);
      // Whatever has a watch record (finished, started or imported from Trakt) is not suggested.
      const exclude = new Set([...(await watch.seenKeys()), ...seeds.map((s) => `${s.type}:t${s.tmdbId}`)]);
      if (source === 'trakt') {
        const entries = await inCatalog(current.db, rankCandidates(await retrying(() => trakt.recommendations())), exclude, limit);
        if (entries.length || !tmdb.enabled) return { entries, source: 'trakt' };
      }
      // The seeds asked side by side (each with its retries).
      const lists = await Promise.all(seeds.map(async (seed) => ({ type: seed.type, items: await retrying(() => tmdb.recommendations(seed.type, seed.tmdbId)) })));
      let entries = await inCatalog(current.db, rankCandidates(lists), exclude, limit);
      let from = seeds.length ? 'history' : 'trending';
      if (entries.length < Math.min(12, limit)) {
        const trending = await Promise.all(TYPES.map(async (type) => ({ type, items: await retrying(() => tmdb.recommendations(type, null)) })));
        const seen = new Set(entries.map((e) => e.key));
        const more = await inCatalog(current.db, rankCandidates(trending), new Set([...exclude, ...seen]), limit - entries.length);
        entries = entries.concat(more);
        if (!seeds.length || !entries.length) from = 'trending';
      }
      return { entries, source: from };
    },
    /** "You might also like" for one title: up to `limit` catalog entries related to it. */
    async forEntry(entry, { tmdbId = null, limit = 20 } = {}) {
      if (!entry || entry.type === 'live') return [];
      const id = tmdbId || entry.tmdbId;
      if (!id) return [];
      const source = await resolveSource({ needsLogin: false });
      if (!source) return [];
      const current = await active.get();
      if (!current) return [];
      const items = await retrying(() => (source === 'trakt' ? trakt.related(entry.type, id) : tmdb.recommendations(entry.type, id)));
      const exclude = new Set([...(await watch.seenKeys()), `${entry.type}:t${id}`, entry.key]);
      return inCatalog(current.db, items.map((item) => ({ type: entry.type, id: item.id })), exclude, limit);
    },
  };
}
