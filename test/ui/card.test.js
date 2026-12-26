import { createCard, cardMeta, formatRating, setAdultCheck } from '../../src/ui/components/card.js';

test('meta line: year, seasons, episodes, tag; subtitle wins', () => {
  expect(cardMeta({ year: 2019, seasons: 7, episodes: 87 })).toBe('2019 · S7 · E87');
  expect(cardMeta({ year: 2001 })).toBe('2001');
  expect(cardMeta({ seasons: 2, tag: 'Series' })).toBe('S2 · Series');
  expect(cardMeta({ year: 2020, subtitle: 'News at 8' })).toBe('News at 8');
  expect(cardMeta({})).toBe('');
});

test('rating text', () => {
  expect(formatRating(7.14)).toBe('7.1');
  expect(formatRating(0)).toBe('');
  expect(formatRating(null)).toBe('');
});

test('card shows title and meta on separate lines, rating and status badges', () => {
  const card = createCard({ name: 'Dark', year: 2017, rating: 8.7, icon: '' }, 'series');
  expect(card.el.querySelector('.card-title').textContent).toBe('Dark');
  expect(card.el.querySelector('.card-meta').textContent).toBe('2017');
  expect(card.el.querySelector('.card-rating').textContent).toBe('8.7');
  expect(card.el.querySelector('.card-rating').classList.contains('visible')).toBe(true);
  expect(card.el.querySelector('.card-status').classList.contains('visible')).toBe(false);
  card.update({ seasons: 3, episodes: 26, status: 'partial' });
  expect(card.el.querySelector('.card-meta').textContent).toBe('2017 · S3 · E26');
  expect(card.el.querySelector('.card-status .icon-hourglass')).not.toBeNull();
  card.update({ status: 'watched' });
  expect(card.el.querySelector('.card-status .icon-check')).not.toBeNull();
  card.update({ status: null });
  expect(card.el.querySelector('.card-status').classList.contains('visible')).toBe(false);
});

test('no rating → no badge', () => {
  const card = createCard({ name: 'X', rating: null }, 'movie');
  expect(card.el.querySelector('.card-rating').classList.contains('visible')).toBe(false);
});

test('adult entries never show a poster: a lock stands in for it', () => {
  setAdultCheck((entry) => entry.adult === true);
  const locked = createCard({ name: 'X', icon: 'http://img/x.jpg', adult: true }, 'movie');
  locked.update({ poster: 'http://img/y.jpg' });
  expect(locked.el.querySelector('img')).toBeNull();
  expect(locked.el.querySelector('.card-placeholder.locked')).not.toBeNull();
  const normal = createCard({ name: 'Y', icon: 'http://img/y.jpg' }, 'movie');
  expect(normal.el.querySelector('.card-placeholder.locked')).toBeNull();
  setAdultCheck(null);
});

test('a favourite filter card shows a skeleton after the dot until the count is known', () => {
  const card = createCard({ name: 'Drama', icon: '', filterKind: 'genre' }, 'movie', { placeholder: 'genres', subtitle: 'Genre' });
  expect(card.el.querySelector('.card-meta').textContent).toBe('Genre');
  card.update({ countLoading: true });
  expect(card.el.querySelector('.card-meta').textContent).toBe('Genre · ');
  expect(card.el.querySelector('.card-meta .skeleton-line')).not.toBeNull();
  card.update({ count: 1033 });
  expect(card.el.querySelector('.card-meta .skeleton-line')).toBeNull();
  expect(card.el.querySelector('.card-meta').textContent).toMatch(/^Genre · 1.?033$/);
});

test('a picture that fails after the card let it go does not break (going back to a grid of channels)', () => {
  const card = createCard({ key: 'live:1', name: 'A', icon: 'http://h/a.png' }, 'live');
  const img = card.el.querySelector('img');
  expect(img).not.toBeNull();
  card.release(); // the card leaves the screen: its picture is let go
  const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined); // jsdom reports listener errors here
  img.dispatchEvent(new Event('error'));
  expect(errors).not.toHaveBeenCalled();
  errors.mockRestore();
  card.restore();
  expect(card.el.querySelector('img')).not.toBeNull(); // shown again when the card comes back
});

test('what the only file of a film or series is beside the year; not with several versions, nor what the title already says', () => {
  const metaOf = (entry, type = 'movie') => createCard({ type, icon: '', year: 2022, defaultId: 1, ...entry }, type).el.querySelector('.card-meta').textContent;
  expect(metaOf({ name: 'Pinocchio', members: [{ id: 1, tags: ['4K', 'ITA'] }] })).toBe('2022 · 4K ITA');
  expect(metaOf({ name: 'Pinocchio', members: [{ id: 1 }] })).toBe('2022');
  expect(metaOf({ name: 'Pinocchio', members: [{ id: 1, tags: ['4K', 'ITA'] }, { id: 2, tags: ['FHD', 'ITA'] }] })).toBe('2022'); // in the version list
  expect(metaOf({ name: 'Pinocchio (2022) 4K', members: [{ id: 1, tags: ['4K'] }] })).toBe('2022'); // "clean titles" off
  expect(metaOf({ name: 'The Last of Us', members: [{ id: 1, tags: ['US'] }] }, 'series')).toBe('2022'); // saved before the fix of versionTags
  expect(metaOf({ name: 'Dark', members: [{ id: 1, tags: ['HD'] }] }, 'series')).toBe('2022 · HD');
  expect(metaOf({ name: 'Rai 1', year: null, members: [{ id: 1, tags: ['HD'] }] }, 'live')).toBe('');
});

test('the title is in a box of its own inside the title line (it grows over the poster with the focus); no tooltip', () => {
  const card = createCard({ name: 'A long title', icon: '' }, 'movie');
  expect(card.el.querySelector('.card-title .card-title-text').textContent).toBe('A long title');
  card.update({ title: 'Another' });
  expect(card.el.querySelector('.card-title').textContent).toBe('Another');
  expect(card.el.querySelectorAll('.card-title-text').length).toBe(1);
  expect(card.el.hasAttribute('data-tip')).toBe(false);
  card.update({ progress: 0.4 });
  expect(card.el.classList.contains('has-progress')).toBe(true);
  expect(card.el.querySelector('.card-title-box > .card-progress span').style.width).toBe('40%'); // it goes up with the title
});
