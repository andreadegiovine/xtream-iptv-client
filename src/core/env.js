export const IS_DEV = typeof __DEV__ !== 'undefined' ? __DEV__ : false;
/** The platform of the build (tizen, webos, android, desktop). */
export const PLATFORM = typeof __PLATFORM__ !== 'undefined' ? __PLATFORM__ : 'tizen';
/**
 * A TV (or a TV box): few, slow cores shared by the page and the workers. The background work asks the provider fewer things at a time
 * there (services/backgroundLimits.js).
 */
export const ON_TV = PLATFORM !== 'desktop';
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';

/**
 * Single place deciding how API URLs reach the provider.
 * In development the dev server proxies them (same origin, no CORS); in production they go direct.
 */
export function wrapApiUrl(url) {
  return IS_DEV ? `/__proxy?u=${encodeURIComponent(url)}` : url;
}
