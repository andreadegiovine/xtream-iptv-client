import { continueWatching } from './continueWatching.js';
import { visibleFavorites } from './favoriteEntries.js';
import { getEntry } from './catalogQuery.js';

/**
 * The lists the user fills (continue watching, favourites) as the app shows them with the active provider: what the catalog does not carry
 * (a title of another provider) or this profile does not see is not counted, and not removed either. `type`: one media type, or all.
 */

/** The records of "Continue watching" whose title is in the catalog. */
export async function continueRecords(ctx, current, type = null) {
  const records = (await continueWatching(ctx, { providerId: current.provider.id, limit: Infinity })).filter((r) => !type || r.type === type);
  const entries = await Promise.all(records.map((r) => getEntry(current.db, r.entryKey).catch(() => null)));
  return records.filter((r, i) => entries[i]);
}

/** How many things each list has: { searches, continue, favorites }. */
export async function countUserLists(ctx) {
  const current = await ctx.active.get();
  const [searches, records, favorites] = await Promise.all([ctx.searchHistory.list(), current ? continueRecords(ctx, current) : [], current ? visibleFavorites(ctx, current) : []]);
  return { searches: searches.length, continue: records.length, favorites: favorites.length };
}
