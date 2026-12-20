import { ON_TV } from '../core/env.js';

/**
 * How many requests the background work keeps going at the same time (the adaptive pace of pacer.js never goes past them). On a TV every
 * answer is read and saved by a worker on the same few cores as the page: with 8 details and 6 genre requests going at once the answer
 * to a key took twice as long. A computer keeps the faster pace.
 */
/** The details of the titles listed without a TMDB id (catalogEnrich.js). */
export const INFO_AT_ONCE = ON_TV ? 3 : 8;
/** TMDB's title search during the same run. */
export const TMDB_SEARCH_AT_ONCE = ON_TV ? 4 : 10;
/** The provider's details asked for genres and people (genreBackfill.js, peopleIndex.js). */
export const DETAILS_AT_ONCE = ON_TV ? 3 : 6;
