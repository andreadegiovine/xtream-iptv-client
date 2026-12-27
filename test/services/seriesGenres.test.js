import { dbClear, dbPut } from '../../src/core/idb.js';
import { openProviderDb } from '../../src/db/providerDb.js';
import { openAppDb } from '../../src/db/appDb.js';
import { syncType } from '../../src/services/catalogSync.js';
import { runTmdbDownload, runGenreBackfill } from '../../src/services/genreBackfill.js';
import { listGenres, genreEntryKeys } from '../../src/services/catalogQuery.js';
import { searchRows } from '../../src/services/searchIndex.js';

const client = (type, rows) => ({ getCategories: async () => [{ category_id: '1', category_name: 'All' }], getStreams: async () => rows });
const film = (id, extra = {}) => ({ stream_id: id, name: `Film ${id}`, category_id: '1', added: String(1000 + id), ...extra });
const serie = (id, extra = {}) => ({ series_id: id, name: `Show ${id}`, category_id: '1', last_modified: String(500 + id), ...extra });
const names = async (db, type) => (await listGenres(db, type)).map((g) => g.name).sort();

test('TMDB done: the series the provider lists without a TMDB id keep the provider\'s genres in the sidebar', async () => {
  const db = await openProviderDb('series-genres-1');
  const appDb = await openAppDb('series-genres-1-app');
  await syncType({ db, client: client('movie', [film(1, { tmdb: '11', genre: 'Action' })]), type: 'movie' });
  await syncType({ db, client: client('series', [serie(1, { genre: 'Drama, Crime' }), serie(2, { tmdb: '22', genre: 'Comedy' }), serie(4, { genre: 'Drama' })]), type: 'series' });
  const tmdb = { enabled: true, details: async (type) => ({ id: 1, genres: [{ name: type === 'movie' ? 'Azione' : 'Commedia' }] }) };
  await runTmdbDownload({ db, appDb, tmdb, language: 'it-IT' });
  expect(await names(db, 'movie')).toEqual(['Azione']); // TMDB's replace the provider's
  expect(await names(db, 'series')).toEqual(['Commedia', 'Crime', 'Drama']);
  expect(await genreEntryKeys(db, 'series', 'drama')).toEqual(['series:i4', 'series:i1']);
  // A later sync that changes something does not take them away.
  await syncType({ db, client: client('series', [serie(1, { genre: 'Drama, Crime' }), serie(2, { tmdb: '22', genre: 'Comedy' }), serie(4, { genre: 'Drama' }), serie(3, { genre: 'Western' })]), type: 'series' });
  expect(await names(db, 'series')).toEqual(['Commedia', 'Crime', 'Drama', 'Western']);
});

test('a database whose series lost their genres (the marker of an earlier version): back at the next run, without a sync', async () => {
  const db = await openProviderDb('series-genres-3');
  const appDb = await openAppDb('series-genres-3-app');
  await syncType({ db, client: client('movie', [film(1, { tmdb: '11', genre: 'Action' })]), type: 'movie' });
  await syncType({ db, client: client('series', [serie(1, { genre: 'Drama' })]), type: 'series' });
  const tmdb = { enabled: true, details: jest.fn(async () => ({ id: 1, genres: [{ name: 'Azione' }] })) };
  await runTmdbDownload({ db, appDb, tmdb, language: 'it-IT' });
  await dbClear(db, 'entry_genre');
  await dbPut(db, 'meta', { key: 'genres:source', source: 'tmdb' });
  expect(await names(db, 'series')).toEqual([]);
  await runTmdbDownload({ db, appDb, tmdb, language: 'it-IT' });
  expect(await names(db, 'series')).toEqual(['Drama']);
  expect(await names(db, 'movie')).toEqual(['Azione']);
  expect(tmdb.details).toHaveBeenCalledTimes(1); // nothing downloaded again
});

test('without TMDB: a run that cannot ask everything asks films and series alike', async () => {
  const db = await openProviderDb('series-genres-2');
  await syncType({ db, client: client('movie', Array.from({ length: 30 }, (_, i) => film(i + 1))), type: 'movie' });
  await syncType({ db, client: client('series', Array.from({ length: 10 }, (_, i) => serie(i + 1))), type: 'series' });
  const xtream = { getVodInfo: async () => ({ info: { genre: 'Action' } }), getSeriesInfo: async () => ({ info: { genre: 'Drama' } }) };
  await runGenreBackfill({ db, xtream, tmdb: null, language: 'en', limit: 12 });
  expect(await names(db, 'series')).toEqual(['Drama']);
  expect(await names(db, 'movie')).toEqual(['Action']);
});

test('search: many films that match do not push the series out', () => {
  const row = (type, i, added) => ({ key: `${type}:${i}`, type, name: `Love ${i}`, keys: [`love ${i}`], added });
  const rows = Array.from({ length: 700 }, (_, i) => row('movie', i, 5000 + i)).concat(Array.from({ length: 5 }, (_, i) => row('series', i, 0)));
  const found = searchRows(rows, 'love', { limit: 100, perType: true });
  expect(found.filter((r) => r.type === 'movie')).toHaveLength(100);
  expect(found.filter((r) => r.type === 'series')).toHaveLength(5);
});
