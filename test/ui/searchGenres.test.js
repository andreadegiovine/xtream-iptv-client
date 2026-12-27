import { openProviderDb } from '../../src/db/providerDb.js';
import { dbPutMany } from '../../src/core/idb.js';
import { FocusManager } from '../../src/ui/focus/FocusManager.js';
import { Action } from '../../src/core/input.js';
import { createSearchPage } from '../../src/ui/pages/searchPage.js';
import { SEARCH_BAR_ZONE } from '../../src/ui/components/topbar.js';

const wait = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

async function open({ history = ['dune', 'batman'], params = {}, films = 150, ratings = null } = {}) {
  const db = await openProviderDb(`search-genres-${Math.random()}`);
  const horror = Array.from({ length: films }, (_, i) => ({ key: `movie:i${i}`, type: 'movie', name: `Horror ${i}`, added: 1000 - i }));
  await dbPutMany(db, 'entries', horror.concat([{ key: 'series:i1', type: 'series', name: 'Horror Show', added: 5 }]));
  const keys = { movie: { horror: horror.map((e) => e.key), drama: [] }, series: { horror: ['series:i1'], crime: [] } };
  const lists = { movie: [{ key: 'horror', name: 'Horror' }, { key: 'drama', name: 'Drama' }], series: [{ key: 'horror', name: 'HORROR' }, { key: 'crime', name: 'Crime' }] };
  let saved = history.slice();
  const ctx = {
    focus: new FocusManager(),
    active: { get: async () => ({ provider: { id: 'p' }, db }) },
    search: { search: jest.fn(async () => []) },
    genres: { list: async (type) => lists[type], entryKeys: async (type, key) => keys[type][key] || [], counts: async () => new Map() },
    ...(ratings ? { ratings: { list: async (type) => Object.keys(ratings[type]).map((age) => ({ age: Number(age), count: 1 })), entryKeys: async (type, age) => ratings[type][age] || [] } } : {}),
    settings: { get: async () => ({}) },
    router: { push: jest.fn() },
    setSearchText: jest.fn(),
    searchHistory: { list: async () => saved.slice(), add: jest.fn(async () => undefined), remove: jest.fn(async (text) => { saved = saved.filter((x) => x !== text); }) },
  };
  ctx.focus.register({ id: SEARCH_BAR_ZONE, canFocus: () => true, count: 1, clamp: (i) => i, model: { getCount: () => 1, navigate: () => ({ type: 'exit' }) }, onFocus() {}, onBlur() {}, onActivate() {}, index: 0 });
  const page = createSearchPage(ctx, params);
  document.body.appendChild(page.el);
  page.mount();
  await wait();
  return { ctx, page, close: () => { page.destroy(); page.el.remove(); } };
}
const texts = (page, selector) => Array.from(page.el.querySelectorAll(selector)).map((n) => n.textContent);

test('the start: the genres of films and series once each, then the last searches under their title', async () => {
  const { ctx, page, close } = await open();
  expect(texts(page, '.search-start .carousel-title')).toEqual(['Genres', 'Recent searches']);
  expect(texts(page, '.search-genres .chip')).toEqual(['Crime', 'Drama', 'Horror']);
  expect(texts(page, '.search-recent .row')).toEqual(['dune', 'batman']);
  page.focusResults();
  expect(ctx.focus.activeId).toBe('searchGenres');
  ctx.focus.handle(Action.DOWN);
  expect(ctx.focus.activeId).toBe('searchRecent');
  ctx.focus.handle(Action.UP);
  ctx.focus.handle(Action.UP);
  expect(ctx.focus.activeId).toBe(SEARCH_BAR_ZONE);
  close();
});

test('a genre: its text in the field, every title of the genre (more than a search shows), films and series', async () => {
  const { ctx, page, close } = await open();
  ctx.focus.focus('searchGenres', 2);
  ctx.focus.handle(Action.ENTER);
  await wait(120);
  expect(ctx.setSearchText).toHaveBeenCalledWith('Genre:Horror');
  expect(ctx.searchHistory.add).toHaveBeenCalledWith('Genre:Horror');
  expect(ctx.search.search).not.toHaveBeenCalled();
  expect(page.el.querySelectorAll('.typed-rows .carousel').length).toBe(2);
  expect(ctx.focus.activeId).toBe('search-movie');
  for (let i = 0; i < 160; i += 1) {
    ctx.focus.handle(Action.RIGHT);
    await wait(2);
  }
  expect(page.el.querySelector('.card.focused .card-title').textContent).toBe('Horror 149');
  close();
});

test('typed by hand: a genre with the prefix and its colon, otherwise a normal search', async () => {
  const { ctx, page, close } = await open();
  await page.setQuery('genere:hor');
  expect(texts(page, '.typed-rows .card-title')).toContain('Horror Show');
  await page.setQuery('Genere:western');
  expect(page.el.querySelectorAll('.typed-rows .card').length).toBe(0);
  expect(page.el.querySelector('.search-status').textContent).not.toBe('');
  expect(ctx.search.search).not.toHaveBeenCalled();
  await page.setQuery('genere horror');
  expect(ctx.search.search).toHaveBeenCalledWith('genere horror', expect.anything());
  await page.setQuery('Genere:');
  expect(page.el.querySelector('.search-start').style.display).toBe('');
  close();
});

test('the bin takes a recent search out; the focus stays on the bins, then goes to the genres', async () => {
  const { ctx, page, close } = await open();
  ctx.focus.focus('searchRecent', 2);
  ctx.focus.handle(Action.RIGHT);
  expect(page.el.querySelector('.search-recent-item:last-child .btn.danger').classList.contains('focused')).toBe(true);
  ctx.focus.handle(Action.ENTER);
  await wait();
  expect(ctx.searchHistory.remove).toHaveBeenCalledWith('batman');
  expect(texts(page, '.search-recent .row')).toEqual(['dune']);
  expect(page.el.querySelector('.search-recent .btn.danger').classList.contains('focused')).toBe(true);
  ctx.focus.handle(Action.ENTER);
  await wait();
  expect(page.el.querySelector('.search-recent').style.display).toBe('none');
  expect(ctx.focus.activeId).toBe('searchGenres');
  close();
});

test('the age ratings between the genres and the recent searches: one shows its films and series', async () => {
  const { ctx, page, close } = await open({ ratings: { movie: { 0: ['movie:i1'], 14: ['movie:i2', 'movie:i3'] }, series: { 14: ['series:i1'] } } });
  expect(texts(page, '.search-start .carousel-title')).toEqual(['Genres', 'Rating', 'Recent searches']);
  expect(texts(page, '.search-ratings .chip')).toEqual(['All ages', '14+']);
  page.focusResults();
  ctx.focus.handle(Action.DOWN);
  expect(ctx.focus.activeId).toBe('searchRatings');
  ctx.focus.handle(Action.DOWN);
  expect(ctx.focus.activeId).toBe('searchRecent');
  ctx.focus.handle(Action.UP);
  expect(ctx.focus.activeId).toBe('searchRatings');
  ctx.focus.focus('searchRatings', 1);
  ctx.focus.handle(Action.ENTER);
  await wait(120);
  expect(ctx.setSearchText).toHaveBeenCalledWith('Rating:14+');
  expect(texts(page, '.typed-rows .card-title')).toEqual(['Horror 2', 'Horror 3', 'Horror Show']);
  expect(ctx.search.search).not.toHaveBeenCalled();
  await page.setQuery('Classificazione:all');
  expect(texts(page, '.typed-rows .card-title')).toEqual(['Horror 1']);
  close();
});
