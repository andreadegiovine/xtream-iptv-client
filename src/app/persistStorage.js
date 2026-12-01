/**
 * Asks the browser to keep the app's data (IndexedDB: providers, profiles, catalog, guide) when the device runs short of space: without
 * it, Chromium (Android TV and Fire TV WebView, desktop) may delete the data of an app to make room. Tizen and webOS keep the data of
 * an installed app anyway. Resolves with true (kept), false (refused) or null (not available).
 */
export async function requestPersistentStorage(storage = typeof navigator !== 'undefined' ? navigator.storage : null) {
  try {
    if (!storage || typeof storage.persist !== 'function') return null;
    if (typeof storage.persisted === 'function' && (await storage.persisted())) return true;
    return Boolean(await storage.persist());
  } catch {
    return null;
  }
}
