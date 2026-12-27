/** Marker in the provider database: every title has been through TMDB, whose genres are now the only ones of `types`. */
export const GENRES_SOURCE_KEY = 'genres:source';

/** True when TMDB's genres are the only ones of `type` (a marker without `types` is of an older version: worked out again). */
export const tmdbOnlyType = (marker, type) => Boolean(marker && marker.types && marker.types.indexOf(type) >= 0);
