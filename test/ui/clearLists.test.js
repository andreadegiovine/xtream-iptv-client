import { openProviderDb } from '../../src/db/providerDb.js';
import { openAppDb } from '../../src/db/appDb.js';
import { dbPutMany } from '../../src/core/idb.js';
import { FocusManager } from '../../src/ui/focus/FocusManager.js';
import { createBrowsePage } from '../../src/ui/pages/browsePage.js';
import { createCollectionsPage } from '../../src/ui/pages/collectionsPage.js';
import { createSyncPanel } from '../../src/ui/components/syncPanel.js';
import { clearContinue, clearFavorites, clearSearches } from '../../src/ui/clearLists.js';
import { countUserLists } from '../../src/services/userLists.js';
import { createPinsService } from '../../src/services/pins.js';
import { createFavoritesService } from '../../src/services/favorites.js';
import { createNavCounts } from '../../src/services/navCounts.js';
import { createSearchHistory } from '../../src/services/searchHistory.js';
import { createWatchState } from '../../src/services/traktService.js';
import { WatchStore } from '../../src/services/watchStore.js';

Element.prototype.scrollIntoView = () => undefined;
const tick = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));
let n = 0;

async function setup({ confirm = true } = {}) {
  n += 1;
  const db = await openProviderDb(`clear-${n}`);
  const film = (id) => ({ key: `movie:t${id}`, type: 'movie', name: `Film ${id}`, added: id });
  await dbPutMany(db, 'entries', [film(1), film(2), film(3), { key: 'series:t9', type: 'series', name: 'Show', added: 9 }]);
  const appDb = await openAppDb(`clear-app-${n}`);
  const navCounts = createNavCounts({ db: appDb, saveDelayMs: 0 });
  await navCounts.load();
  const trakt = { enabled: true, isConnected: async () => false, reportWatched: async () => false, rewindAll: jest.fn(async () => true) };
  const ctx = {
    focus: new FocusManager(),
    active: { get: async () => ({ provider: { id: 'p' }, db }) },
    settings: { get: async () => ({}), getExcluded: async () => new Set() },
    pins: createPinsService({ db: appDb }),
    favorites: createFavoritesService({ db: appDb }),
    searchHistory: createSearchHistory({ db: appDb }),
    watch: createWatchState({ store: new WatchStore(appDb), trakt }),
    trakt,
    navCounts,
    genres: { list: async () => [], counts: async () => new Map() },
    suggestions: { build: async () => ({ entries: [] }) },
    notices: { success: jest.fn(), info: jest.fn() },
    dialogs: { confirm: jest.fn(async () => confirm) },
    refreshTopbar: jest.fn(async () => undefined),
    openEntry: jest.fn(),
    router: { push: jest.fn() },
  };
  const watched = (entryKey, type, position, episodeKey) => ctx.watch.save({ key: episodeKey ? `${entryKey}|${episodeKey}` : entryKey, entryKey, type, episodeKey, providerId: 'p', title: 'x', duration: 100, position });
  await watched('movie:t1', 'movie', 40);
  await watched('movie:t2', 'movie', 50);
  await watched('movie:t77', 'movie', 50); // not in this catalog
  await watched('series:t9', 'series', 100, 's1e1');
  await watched('series:t9', 'series', 30, 's1e2');
  await ctx.favorites.toggle('p', 'movie:t1', 'movie');
  await ctx.favorites.toggle('p', 'movie:t88', 'movie'); // not in this catalog
  await ctx.favorites.toggle('p', 'series:t9', 'series');
  return { ctx, db, trakt };
}

async function openSection(ctx, kind, type = 'movie') {
  const page = createBrowsePage(ctx, { type, section: 'movies', filter: { kind } });
  document.body.appendChild(page.el);
  page.mount();
  await tick(120);
  return page;
}
const names = (page) => Array.from(page.el.querySelectorAll('.browse-cat-name')).map((node) => node.textContent);
const bin = (page) => page.el.querySelector('.browse-head .danger');

test.each([
  ['continue', 'Continue watching', 2],
  ['favorites', 'Favorites', 1],
])('%s of the films: the bin empties the section, its entry leaves the sidebar, the page stays with nothing', async (kind, label, cards) => {
  const { ctx } = await setup();
  const page = await openSection(ctx, kind);
  expect(page.el.querySelectorAll('.browse-grid .card')).toHaveLength(cards);
  expect(names(page)).toContain(label);
  expect(bin(page).style.display).toBe('');
  ctx.focus.focus('browseHead', 0);
  expect(bin(page).classList.contains('focused')).toBe(true);
  ctx.focus.active.onActivate(0);
  await tick(120);
  expect(ctx.dialogs.confirm).toHaveBeenCalledTimes(1);
  expect(names(page)).not.toContain(label);
  expect(page.el.querySelectorAll('.browse-grid .card')).toHaveLength(0);
  expect(page.el.querySelector('.browse-empty').style.display).toBe('');
  expect(page.el.querySelector('.browse-empty').textContent).toBe('No content available...');
  expect(page.el.querySelector('.browse-title').textContent).toBe(label);
  expect(bin(page).style.display).toBe('none');
  expect(page.el.querySelector('.browse-cat.current')).toBeNull();
  expect(ctx.focus.activeId).toBe('browseCategories');
  expect(ctx.navCounts.get('p', `movie:${kind}`)).toBe(0);
  // The other type, and what the catalog does not carry, stay.
  const counts = await countUserLists(ctx);
  expect(kind === 'continue' ? counts.continue : counts.favorites).toBe(1);
  if (kind === 'favorites') expect(await ctx.favorites.has('p', 'movie:t88')).toBe(true);
  else expect((await ctx.watch.get('movie:t77')).position).toBe(50);
  // "Show all" opens as usual afterwards.
  ctx.focus.active.onActivate(0);
  await tick(120);
  expect(page.el.querySelectorAll('.browse-grid .card')).toHaveLength(3);
  expect(bin(page).style.display).toBe('none');
  page.destroy();
  page.el.remove();
});

test('cancelled: nothing changes; no bin on the other grids', async () => {
  const { ctx } = await setup({ confirm: false });
  const page = await openSection(ctx, 'favorites');
  ctx.focus.focus('browseHead', 0);
  ctx.focus.active.onActivate(0);
  await tick();
  expect(page.el.querySelectorAll('.browse-grid .card')).toHaveLength(1);
  expect(await ctx.favorites.has('p', 'movie:t1')).toBe(true);
  page.destroy();
  page.el.remove();
  const all = await openSection(ctx, 'all');
  expect(bin(all).style.display).toBe('none');
  all.destroy();
  all.el.remove();
});

test('the favourite collections have the bin too', async () => {
  const { ctx } = await setup();
  const list = [{ id: 'a', name: 'Marvel', entryKeys: ['movie:t1'] }, { id: 'b', name: 'Other', entryKeys: ['movie:t2'] }];
  ctx.collections = { list: async () => list, get: async (id) => list.find((c) => c.id === id) };
  await ctx.favorites.toggle('p', 'collection:a', 'collection');
  const page = createCollectionsPage(ctx, {});
  document.body.appendChild(page.el);
  page.restoreState({ item: { kind: 'favorites' }, genresExpanded: true });
  page.mount();
  await tick(120);
  expect(page.el.querySelectorAll('.browse-grid .card')).toHaveLength(1);
  ctx.focus.focus('collectionsHead', 0);
  ctx.focus.active.onActivate(0);
  await tick();
  expect(names(page)).not.toContain('Favorites');
  expect(page.el.querySelector('.browse-empty').textContent).toBe('No content available...');
  expect(page.el.querySelector('.browse-cat.current')).toBeNull();
  expect(await ctx.favorites.has('p', 'collection:a')).toBe(false);
  expect(await ctx.favorites.has('p', 'movie:t1')).toBe(true);
  page.destroy();
  page.el.remove();
});

test('Settings › Catalog: the three lists with their numbers, each emptied for the whole catalog', async () => {
  const { ctx, trakt } = await setup();
  await ctx.searchHistory.add('dune');
  await ctx.searchHistory.add('batman');
  ctx.catalog = { getState: () => ({ running: false, types: {} }), readStatus: async () => ({}), onChange: () => () => undefined };
  const panel = createSyncPanel(ctx);
  await panel.refreshLists();
  const value = (label) => Array.from(panel.el.querySelectorAll('.sync-row')).find((row) => row.querySelector('.sync-name').textContent === label).querySelector('.sync-status').textContent;
  expect([value('Recent searches'), value('Continue watching'), value('Favorites')]).toEqual(['2', '3', '2']);
  expect(await clearSearches(ctx)).toBe(true);
  expect(await clearContinue(ctx)).toBe(true);
  expect(ctx.dialogs.confirm.mock.calls[1][0].message).toMatch(/3.*episodes already watched/); // a series: said before
  expect(await clearFavorites(ctx)).toBe(true);
  await panel.refreshLists();
  expect([value('Recent searches'), value('Continue watching'), value('Favorites')]).toEqual(['0', '0', '0']);
  // As "Rewind" on a title: the film kept at its start, every episode of the series forgotten; Trakt told once for all.
  expect((await ctx.watch.get('movie:t1')).position).toBe(0);
  expect(await ctx.watch.recentForEntry('series:t9')).toEqual([]);
  expect(trakt.rewindAll).toHaveBeenCalledTimes(1);
  expect(trakt.rewindAll.mock.calls[0][0].map((r) => r.entryKey).sort()).toEqual(['movie:t1', 'movie:t2', 'series:t9']);
  // Nothing left: said, not asked.
  ctx.dialogs.confirm.mockClear();
  expect(await clearFavorites(ctx)).toBe(false);
  expect(ctx.dialogs.confirm).not.toHaveBeenCalled();
});
