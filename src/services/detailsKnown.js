import { dbGet } from '../core/idb.js';

/**
 * The provider's details of `entry` already read by the title details' run (catalogEnrich.js keeps what they give in the "enrich" store,
 * by the title's id): { genre, cast, director, … }, or null when they were not read (or read before the people were kept with them).
 * The genre and people searches use them instead of asking the provider the same details again.
 */
export async function knownDetails(db, entry) {
  if (!db || !entry || !db.objectStoreNames.contains('enrich')) return null;
  const record = await dbGet(db, 'enrich', `${entry.type}:${entry.defaultId}`).catch(() => null);
  return record && record.checkedAt && record.cast !== undefined ? record : null;
}
