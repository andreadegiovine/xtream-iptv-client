import { parseSearchPrefix, matchGenres, uniteGenres, matchRatings, uniteRatings, createEntryReader } from '../../src/services/genreSearch.js';

test.each([
  ['Genere:Horror', { kind: 'genre', text: 'Horror' }],
  ['genre: science fiction ', { kind: 'genre', text: 'science fiction' }],
  ['Genere:', { kind: 'genre', text: '' }],
  ['Classificazione:14+', { kind: 'rating', text: '14+' }],
  ['rating: 18', { kind: 'rating', text: '18' }],
  ['Classificazione 14', null],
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

test('ratings: once each, youngest first; the age however it is written, otherwise the labels that start with the text', () => {
  const ages = uniteRatings([{ age: 14 }, { age: 0 }, { age: 6 }], [{ age: 14 }, { age: 18 }, { age: 1 }]);
  expect(ages).toEqual([0, 1, 6, 14, 18]);
  const label = (age) => (age === 0 ? 'Per tutti' : `${age}+`);
  const find = (text) => matchRatings(ages.filter((age) => age !== 1), text, label);
  ['14', '14+', 'VM14', 'vm 14'].forEach((text) => expect(find(text)).toEqual([14]));
  expect(find('per tutti')).toEqual([0]);
  expect(find('per')).toEqual([0]);
  expect(find('1')).toEqual([14, 18]);
  expect(matchRatings(ages, '1', label)).toEqual([1]);
  expect(find('99')).toEqual([]);
  expect(find('')).toEqual([]);
});

test('createEntryReader: the titles a few at a time, the missing ones skipped', async () => {
  const keys = Array.from({ length: 10 }, (_, i) => `k${i}`);
  const reader = createEntryReader(keys, async (key) => (key === 'k1' || key === 'k2' ? undefined : key));
  expect(await reader.next(4)).toEqual(['k0', 'k3', 'k4', 'k5']);
  expect(await reader.next(10)).toEqual(['k6', 'k7', 'k8', 'k9']);
  expect(await reader.next(5)).toEqual([]);
});
