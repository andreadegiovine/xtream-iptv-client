import { kvGet, kvSet } from '../db/kv.js';

/** The key of a choice: the provider (a stream id is its own) and the title. Synced between TVs (sync/items.js). */
export const VERSION_PREFIX = 'version:';
export const versionKey = (providerId, entryKey) => `${VERSION_PREFIX}${providerId}|${entryKey}`;

/**
 * The version chosen for a film or a series with several ones, kept in the profile's database: its page opens on it again. A series has
 * one choice for all its episodes.
 */
export function createVersionStore(db) {
  return {
    save: (providerId, entryKey, id) => kvSet(db, versionKey(providerId, entryKey), { id, savedAt: Date.now() }),
    /** The member of `entry` chosen earlier; null when none was, or the provider does not list it any more. */
    async memberOf(providerId, entry) {
      const saved = await kvGet(db, versionKey(providerId, entry.key), null);
      return (saved && entry.members.find((m) => String(m.id) === String(saved.id))) || null;
    },
  };
}
