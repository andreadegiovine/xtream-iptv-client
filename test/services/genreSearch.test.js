import { parseSearchPrefix, matchGenres, uniteGenres, createEntryReader } from '../../src/services/genreSearch.js';

test.each([
  ['Genere:Horror', { kind: 'genre', text: 'Horror' }],
  ['genre: science fiction ', { kind: 'genre', text: 'science fiction' }],
  ['Genere:', { kind: 'genre', text: '' }],
  ['Genere Horror', null], // always with the colon
  ['Genere', null],
  ['Batman: Begins', null],
  ['Horror', null],
])('parseSearchPrefix %s', (query, expected) => {
  expect(parseSearchPrefix(query)).toEqual(expected);
});

test('uniteGenres: films and series, once each, by name', () => {
  const films = [{ key: 'horror', name: 'Horror' }, { key: 'azione', name: 'Azione' }];
  const series = [{ key: 'horror', name: 'HORROR' }, { key: 'crime', name: 'Crime' }];
  expect(uniteGenres(films, series).map((g) => g.name)).toEqual(['Azione', 'Crime', 'Horror']);
});

test('matchGenres: the named one, otherwise the words that start with the text', () => {
  const genres = ['Azione', 'Azione & Avventura', 'Fantascienza', 'Fantasy', 'Sci-fi & Fantasy'].map((name) => ({ name, key: name.toLowerCase().replace(/[^a-z]+/g, '-') }));
  const names = (text) => matchGenres(genres, text).map((g) => g.name);
  expect(names('azione')).toEqual(['Azione']);
  expect(names('avv')).toEqual(['Azione & Avventura']);
  expect(names('fanta')).toEqual(['Fantascienza', 'Fantasy', 'Sci-fi & Fantasy']);
  expect(names('zione')).toEqual([]);
  expect(names('')).toEqual([]);
});

test('createEntryReader: the titles a few at a time, the missing ones skipped', async () => {
  const keys = Array.from({ length: 10 }, (_, i) => `k${i}`);
  const reader = createEntryReader(keys, async (key) => (key === 'k1' || key === 'k2' ? undefined : key));
  expect(await reader.next(4)).toEqual(['k0', 'k3', 'k4', 'k5']);
  expect(await reader.next(10)).toEqual(['k6', 'k7', 'k8', 'k9']);
  expect(await reader.next(5)).toEqual([]);
});
